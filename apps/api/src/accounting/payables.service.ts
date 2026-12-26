import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CapexMilestoneStatus, NormalSide, Prisma, PurchaseInvoiceStatus, PurchaseMatchStatus } from '@lc/db';
import { addDays, deductibilityOnCreate, deductibilityOnPay, formatVnd, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService, readBook } from './accounting.service';
import { ApproveVarianceDto, AttachInvoicesDto, CancelInvoiceDto, PurchaseInvoiceDto, SettlementDto, SupplierDto, UpdateSupplierDto } from './dto';
import { matchManualInvoiceTx, readyForPayment } from './three-way-match';
import { LedgerService } from './ledger.service';
import { nextNonCashVatRefTx, noncashThreshold, openPaymentsTx, retentionHeldTx, reversedInvoiceVouchersTx, reverseNonCashVatTx, SRC_NONCASH_VAT, SRC_PURCHASE, SRC_SETTLEMENT, supplierPositionTx, unpaidInvoiceCountTx, unpaidInvoicesTx } from './purchase-payment';

export { noncashThreshold, SRC_NONCASH_VAT } from './purchase-payment';

/** Tài khoản được ghi Nợ từ hoá đơn mua vào: vật tư, hàng hoá, TSCĐ, XDCB, chi phí trả trước, chi phí SXKD, chi phí khác. */
const PURCHASE_PREFIXES = ['152', '153', '154', '156', '211', '213', '241', '242', '621', '622', '627', '632', '641', '642', '811'];
const CASH = { CASH: '1111', BANK: '1121' } as const;
export const NO_PARTNER = 'NONE';

type PartnerKey = { partnerType: string | null; partnerId: string | null };
const key = (p: PartnerKey) => `${p.partnerType ?? NO_PARTNER}:${p.partnerId ?? ''}`;

/**
 * Công nợ theo đối tượng (sổ chi tiết TK 131, 331, 334…), nhà cung cấp, hoá đơn đầu vào và thu/chi thanh toán công nợ.
 * Mọi bút toán đi qua LedgerService nên vẫn chịu các ràng buộc của sổ cái (cân, không sửa, không ghi vào kỳ đã khoá).
 */
@Injectable()
export class PayablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly acc: AccountingService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ nhà cung cấp

  suppliers() {
    return this.prisma.supplier.findMany({ orderBy: { code: 'asc' } });
  }

  async createSupplier(dto: SupplierDto, u: AuthUser) {
    if (await this.prisma.supplier.findUnique({ where: { code: dto.code } })) throw new ConflictException('Mã nhà cung cấp đã có');
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.supplier.create({ data: dto });
      await this.audit.log(tx, { actor: u.username, action: 'supplier.create', entity: 'supplier', entityId: s.id, after: s });
      return s;
    });
  }

  async updateSupplier(id: string, dto: UpdateSupplierDto, u: AuthUser) {
    const before = await this.prisma.supplier.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có nhà cung cấp');
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.supplier.update({ where: { id }, data: dto });
      await this.audit.log(tx, { actor: u.username, action: 'supplier.update', entity: 'supplier', entityId: id, before, after: s });
      return s;
    });
  }

  // ------------------------------------------------------------ hoá đơn đầu vào

  /** Hoá đơn đầu vào trong kỳ, kèm số chứng từ chi đã trả hoá đơn (nếu khoản trả có gắn hoá đơn). */
  async invoices(from: string, to: string, propertyId?: string, supplierId?: string) {
    const list = await this.prisma.purchaseInvoice.findMany({
      where: { postingDate: { gte: toDbDate(from), lte: toDbDate(to) }, propertyId, supplierId },
      include: { supplier: { select: { code: true, name: true, taxCode: true } } },
      orderBy: [{ postingDate: 'asc' }, { createdAt: 'asc' }],
      take: 2000,
    });
    const entryIds = [...new Set(list.flatMap((i) => (i.paidEntryId ? [i.paidEntryId] : [])))];
    const vouchers = entryIds.length ? await this.prisma.glEntry.findMany({ where: { id: { in: entryIds } }, select: { id: true, voucherNo: true, propertyId: true } }) : [];
    const by = new Map(vouchers.map((v) => [v.id, v]));
    // paidVoucherPropertyId: cơ sở đứng tên chứng từ chi (null = văn phòng công ty), để màn hình mở đúng chứng từ ở Sổ nhật ký
    return list.map((i) => {
      const v = i.paidEntryId ? by.get(i.paidEntryId) : undefined;
      return { ...i, paidVoucherNo: v?.voucherNo ?? null, paidVoucherPropertyId: v?.propertyId ?? null };
    });
  }

  async createInvoice(dto: PurchaseInvoiceDto, u: AuthUser) {
    this.acc.assertScope(u, dto.propertyId);
    const supplier = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId } });
    if (!supplier?.isActive) throw new BadRequestException('Nhà cung cấp không tồn tại hoặc đã ngừng');
    if (!PURCHASE_PREFIXES.some((p) => dto.expenseAccount.startsWith(p))) throw new BadRequestException(`TK ghi Nợ phải thuộc nhóm ${PURCHASE_PREFIXES.join(', ')}`);
    const net = BigInt(dto.net);
    if (net <= 0n) throw new BadRequestException('Tiền hàng phải lớn hơn 0');
    const rate = dto.vatRateBp ?? null;
    const calc = rate === null ? 0n : (net * BigInt(rate) + 5000n) / 10000n;
    const vat = dto.vat !== undefined ? BigInt(dto.vat) : calc;
    if (rate === null && vat !== 0n) throw new BadRequestException('Hàng không chịu thuế thì tiền thuế bằng 0');
    // Hoá đơn có thể làm tròn khác cách tính của PMS một chút; lệch nhiều là nhập sai
    if (vat - calc > 1000n || calc - vat > 1000n) throw new BadRequestException(`Tiền thuế ${vat} lệch quá xa ${calc} (tiền hàng × thuế suất)`);
    const postingDate = (dto.postingDate ?? dto.invoiceDate) as IsoDate;
    if (postingDate < dto.invoiceDate) throw new BadRequestException('Ngày ghi sổ không trước ngày hoá đơn');
    const dueDate = dto.dueDate ?? addDays(dto.invoiceDate as IsoDate, supplier.paymentTermDays);
    const total = net + vat;
    const id = randomUUID();
    const serial = dto.serial.trim().toUpperCase();

    const dup = await this.prisma.purchaseInvoice.findUnique({ where: { supplierId_serial_invoiceNo: { supplierId: supplier.id, serial, invoiceNo: dto.invoiceNo } } });
    if (dup) throw new ConflictException(`Hoá đơn ${serial} số ${dto.invoiceNo} của ${supplier.name} đã nhập`);

    if (dto.purchaseOrderId) {
      const po = await this.prisma.purchaseOrder.findUnique({ where: { id: dto.purchaseOrderId }, select: { supplierId: true, propertyId: true, status: true } });
      if (!po || po.propertyId !== dto.propertyId) throw new BadRequestException('Đơn mua không thuộc cơ sở này');
      if (po.supplierId !== supplier.id) throw new BadRequestException('Đơn mua của nhà cung cấp khác');
      if (po.status === 'CANCELLED') throw new BadRequestException('Đơn mua đã huỷ');
    }

    await this.prisma.$transaction(async (tx) => {
      const desc = `${dto.description} (HĐ ${serial}/${dto.invoiceNo})`;
      const match = dto.purchaseOrderId ? await matchManualInvoiceTx(tx, dto.purchaseOrderId, net) : null;
      const e = await this.ledger.postTx(tx, {
        voucherType: 'TH',
        postingDate,
        docDate: dto.invoiceDate as IsoDate,
        propertyId: dto.propertyId,
        description: `Mua hàng ${supplier.name}: ${desc}`,
        counterparty: supplier.name,
        source: SRC_PURCHASE,
        sourceRef: `PI:${id}`,
        actor: u.username,
        lines: [
          { account: dto.expenseAccount, debit: net, description: desc, usaliDept: dto.usaliDept ?? null },
          { account: '1331', debit: vat, description: `Thuế GTGT đầu vào ${desc}` },
          { account: '331', credit: total, description: desc, partnerType: 'SUPPLIER', partnerId: supplier.id },
        ],
      });
      await tx.purchaseInvoice.create({
        data: { id, supplierId: supplier.id, propertyId: dto.propertyId, serial, invoiceNo: dto.invoiceNo, invoiceDate: toDbDate(dto.invoiceDate), postingDate: toDbDate(postingDate), dueDate: toDbDate(dueDate), description: dto.description, expenseAccount: dto.expenseAccount, usaliDept: dto.usaliDept ?? null, net, vatRateBp: rate, vat, total, glEntryId: e.id, createdBy: u.username, taxDeductibility: deductibilityOnCreate(total, noncashThreshold()), purchaseOrderId: dto.purchaseOrderId ?? null, ...(match ? { matchStatus: match.status, matchDetail: match as unknown as Prisma.InputJsonValue } : {}) },
      });
      if (match?.status === PurchaseMatchStatus.VARIANCE) await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'purchase_invoice.match_variance', entity: 'purchase_invoice', entityId: id, after: { reasons: match.reasons } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'purchase_invoice.create', entity: 'purchase_invoice', entityId: id, after: { supplier: supplier.code, serial, invoiceNo: dto.invoiceNo, total, voucherNo: e.voucherNo } });
    });
    return this.invoice(id);
  }

  async invoice(id: string) {
    const i = await this.prisma.purchaseInvoice.findUnique({ where: { id }, include: { supplier: { select: { code: true, name: true, taxCode: true } }, purchaseOrder: { select: { orderNo: true } } } });
    if (!i) throw new NotFoundException('Không có hoá đơn');
    return { ...i, readyForPayment: readyForPayment(i) };
  }

  // ------------------------------------------------------------ Phase 49: đối chiếu 3 chiều

  /** Danh sách hoá đơn theo trạng thái đối chiếu (mặc định: đang lệch, chờ quản lý duyệt). */
  async matchQueue(q: { status?: string; propertyId?: string; supplierId?: string }) {
    const list = await this.prisma.purchaseInvoice.findMany({
      where: { matchStatus: (q.status as PurchaseMatchStatus | undefined) ?? PurchaseMatchStatus.VARIANCE, status: PurchaseInvoiceStatus.POSTED, propertyId: q.propertyId, supplierId: q.supplierId },
      include: { supplier: { select: { code: true, name: true } }, purchaseOrder: { select: { orderNo: true } } },
      orderBy: [{ invoiceDate: 'asc' }],
      take: 500,
    });
    return list.map((i) => ({ ...i, readyForPayment: readyForPayment(i) }));
  }

  /**
   * Quản lý ký duyệt chênh lệch: hoá đơn chuyển VARIANCE_APPROVED và được thanh toán. Người lập hoá đơn không tự duyệt.
   * Quyền AP.MATCH.APPROVE (quản lý), nhật ký nhạy cảm.
   */
  async approveVariance(id: string, dto: ApproveVarianceDto, u: AuthUser) {
    const inv = await this.invoice(id);
    this.acc.assertScope(u, inv.propertyId);
    if (inv.status !== PurchaseInvoiceStatus.POSTED) throw new ConflictException('Hoá đơn đã huỷ');
    if (inv.matchStatus !== PurchaseMatchStatus.VARIANCE) throw new ConflictException('Hoá đơn không có chênh lệch chờ duyệt');
    if (inv.createdBy && inv.createdBy === u.username) throw new ConflictException('Người lập hoá đơn không tự duyệt chênh lệch: nhờ quản lý khác');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.purchaseInvoice.updateMany({ where: { id, matchStatus: PurchaseMatchStatus.VARIANCE }, data: { matchStatus: PurchaseMatchStatus.VARIANCE_APPROVED, varianceApprovedBy: u.username, varianceApprovedAt: new Date(), varianceReason: dto.reason.trim() } });
      if (n.count !== 1) throw new ConflictException('Hoá đơn vừa được duyệt');
      await this.audit.log(tx, { actor: u.username, propertyId: inv.propertyId, action: 'purchase_invoice.variance_approve', entity: 'purchase_invoice', entityId: id, before: { matchStatus: inv.matchStatus, detail: inv.matchDetail }, after: { reason: dto.reason.trim() }, sensitive: true });
    });
    return this.invoice(id);
  }

  /** Hoá đơn được chỉ định trả: đúng nhà cung cấp, còn hiệu lực, không lệch đối chiếu chưa duyệt, mốc công trình đã nghiệm thu. */
  private async assertInvoicesReady(tx: Prisma.TransactionClient, supplierId: string, invoiceIds?: string[]) {
    if (!invoiceIds?.length) return;
    const list = await tx.purchaseInvoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, serial: true, invoiceNo: true, supplierId: true, status: true, matchStatus: true, glEntryId: true } });
    if (list.length !== new Set(invoiceIds).size) throw new BadRequestException('Có hoá đơn không tồn tại');
    for (const i of list) {
      if (i.supplierId !== supplierId) throw new BadRequestException(`Hoá đơn ${i.serial}/${i.invoiceNo} của nhà cung cấp khác`);
      if (!readyForPayment(i)) throw new ConflictException(`Hoá đơn ${i.serial}/${i.invoiceNo} ${i.status !== 'POSTED' ? 'đã huỷ' : 'lệch đối chiếu PO / nhập kho, chờ quản lý duyệt chênh lệch'}`);
    }
    // chứng từ ghi sổ của hoá đơn đã bị đảo ở Sổ nhật ký: sổ cái không còn công nợ của hoá đơn đó
    const reversed = await reversedInvoiceVouchersTx(tx, list);
    const gone = list.find((i) => reversed.has(i.id));
    if (gone) throw new ConflictException({ code: 'INVOICE_VOUCHER_REVERSED', message: `Hoá đơn ${gone.serial}/${gone.invoiceNo}: chứng từ ghi sổ đã bị đảo (${reversed.get(gone.id)}), sổ cái không còn công nợ của hoá đơn này để trả` });
    // Phase 85: hoá đơn nhà thầu gắn mốc công trình chưa nghiệm thu
    const pend = await tx.capexMilestone.findFirst({ where: { purchaseInvoiceId: { in: invoiceIds }, status: CapexMilestoneStatus.PENDING }, select: { name: true, project: { select: { code: true } } } });
    if (pend) throw new ConflictException(`Hoá đơn gắn mốc "${pend.name}" của dự án ${pend.project.code} chưa có biên bản nghiệm thu: chưa trả được`);
  }

  /**
   * Chặn trả NCC khi còn hoá đơn lệch chưa duyệt: khoản trả không vượt công nợ 331 của NCC trừ tổng hoá đơn đang lệch.
   * Nếu chỉ định hoá đơn được trả thì mọi hoá đơn đó phải sẵn sàng thanh toán.
   */
  private async assertPayable(tx: Prisma.TransactionClient, supplierId: string, amount: bigint, invoiceIds?: string[]) {
    await this.assertInvoicesReady(tx, supplierId, invoiceIds);
    const held = await tx.purchaseInvoice.aggregate({
      where: {
        supplierId, status: PurchaseInvoiceStatus.POSTED,
        OR: [{ matchStatus: PurchaseMatchStatus.VARIANCE }, { id: { in: (await tx.capexMilestone.findMany({ where: { status: CapexMilestoneStatus.PENDING, purchaseInvoiceId: { not: null } }, select: { purchaseInvoiceId: true } })).map((m) => m.purchaseInvoiceId!) } }],
      },
      _sum: { total: true },
    });
    // Phase 163: tiền giữ lại bảo hành của mốc đã nghiệm thu, chưa đến lúc trả
    const [ret] = await tx.$queryRaw<{ s: bigint | null }[]>`
      SELECT SUM(m.retention_amount)::bigint AS s FROM capex_milestones m JOIN purchase_invoices i ON i.id = m.purchase_invoice_id
      WHERE m.status = 'CERTIFIED' AND m.retention_released_at IS NULL AND m.retention_amount > 0 AND i.status = 'POSTED' AND i.supplier_id = ${supplierId}::uuid`;
    const heldTotal = (held._sum.total ?? 0n) + (ret?.s ?? 0n);
    if (heldTotal === 0n) return;
    const [r] = await tx.$queryRaw<{ bal: bigint | null }[]>`
      SELECT SUM(l.credit - l.debit)::bigint AS bal FROM gl_lines l
      WHERE l.account_code LIKE '331%' AND l.partner_type = 'SUPPLIER' AND l.partner_id = ${supplierId}`;
    const payable = (r?.bal ?? 0n) - heldTotal;
    if (amount > payable) throw new ConflictException(`Nhà cung cấp còn ${heldTotal} ₫ hoá đơn lệch đối chiếu chưa được duyệt, gắn mốc công trình chưa nghiệm thu hoặc tiền giữ lại bảo hành chưa đến hạn trả: chỉ trả được tối đa ${payable > 0n ? payable : 0n} ₫`);
  }

  /**
   * Huỷ hoá đơn đã nhập: lập bút toán đảo ở ngày chỉ định (kỳ cũ đã khoá thì ghi vào kỳ đang mở).
   * Hoá đơn từ ngưỡng đã trả tiền mặt có thêm bút toán loại thuế khỏi khấu trừ (Nợ TK chi phí, Có 1331): bút toán đó được đảo theo,
   * nếu không sổ cái còn treo phần thuế của một hoá đơn đã huỷ. Dấu đã trả trên hoá đơn giữ nguyên để còn lần ra chứng từ chi; số
   * tiền đã trả thành tiền chưa gắn hoá đơn (gắn được vào hoá đơn thay thế bằng Ghi nhận đã trả).
   */
  async cancelInvoice(id: string, dto: CancelInvoiceDto, u: AuthUser) {
    const inv = await this.invoice(id);
    this.acc.assertScope(u, inv.propertyId);
    if (inv.status === PurchaseInvoiceStatus.CANCELLED) throw new ConflictException('Hoá đơn đã huỷ');
    if (inv.stockDocId) throw new ConflictException('Hoá đơn ghi từ phiếu nhập kho: huỷ phiếu nhập ở phân hệ Kho để trả hàng và đảo bút toán');
    if (dto.postingDate < fromDbDate(inv.postingDate)) throw new BadRequestException('Ngày huỷ không trước ngày ghi sổ hoá đơn');
    const out = await this.prisma.$transaction(async (tx) => {
      // khoá dòng hoá đơn rồi mới đọc trạng thái: một lần trả đang ghi dở xong trước, lần huỷ này thấy đúng bút toán loại thuế của nó
      const [cur] = await tx.$queryRaw<{ status: string; tax: string; paid_entry_id: string | null }[]>`SELECT status::text AS status, tax_deductibility::text AS tax, paid_entry_id FROM purchase_invoices WHERE id = ${id}::uuid FOR UPDATE`;
      if (cur?.status !== PurchaseInvoiceStatus.POSTED) throw new ConflictException('Hoá đơn đã huỷ');
      const r = await this.ledger.reverseTx(tx, inv.glEntryId as string, dto.postingDate as IsoDate, `huỷ hoá đơn ${inv.serial}/${inv.invoiceNo}: ${dto.reason}`, u.username);
      const adjusted = cur.tax === 'NON_DEDUCTIBLE_TAX_ADJUSTMENT';
      const vatReversal = adjusted ? await reverseNonCashVatTx(tx, this.ledger, id, dto.postingDate as IsoDate, `huỷ hoá đơn ${inv.serial}/${inv.invoiceNo}`, u.username) : null;
      const n = await tx.purchaseInvoice.updateMany({
        where: { id, status: PurchaseInvoiceStatus.POSTED },
        data: { status: PurchaseInvoiceStatus.CANCELLED, cancelEntryId: r.id, cancelReason: dto.reason, ...(adjusted ? { taxDeductibility: deductibilityOnCreate(inv.total, noncashThreshold()) } : {}) },
      });
      if (n.count !== 1) throw new ConflictException('Hoá đơn đã huỷ');
      await this.audit.log(tx, { actor: u.username, propertyId: inv.propertyId, action: 'purchase_invoice.cancel', entity: 'purchase_invoice', entityId: id, after: { reason: dto.reason, reversal: r.voucherNo, vatAdjustmentReversal: vatReversal ?? undefined }, sensitive: true });
      const paidBy = cur.paid_entry_id ? await tx.glEntry.findUnique({ where: { id: cur.paid_entry_id }, select: { voucherNo: true, reversedBy: { select: { id: true } } } }) : null;
      return { vatReversal, paidVoucherNo: paidBy && !paidBy.reversedBy ? paidBy.voucherNo : null };
    });
    // vatAdjustmentReversal: số chứng từ đảo bút toán loại thuế (nếu có). paidVoucherNo: chứng từ chi đã trả hoá đơn này còn hiệu lực,
    // tiền của nó nay là tiền đã trả chưa gắn hoá đơn. Màn hình dùng hai giá trị này để nói rõ việc vừa làm.
    return { ...(await this.invoice(id)), vatAdjustmentReversal: out.vatReversal, paidVoucherNo: out.paidVoucherNo };
  }

  // ------------------------------------------------------------ trả nhà cung cấp

  /**
   * Dữ liệu cho khung Trả nhà cung cấp: vị thế công nợ so với sổ cái (còn phải trả, tổng hoá đơn chưa trả, tiền đã trả chưa gắn
   * hoá đơn), hoá đơn chưa trả để tích, và các chứng từ chi có thể đứng tên khi ghi nhận hoá đơn đã trả bằng khoản chi trước đó.
   * Vị thế tính toàn công ty; hoá đơn và chứng từ lọc theo cơ sở đang chọn.
   */
  async supplierPayables(supplierId: string, propertyId: string | undefined, u: AuthUser) {
    this.acc.assertScope(u, propertyId);
    const supplier = await this.prisma.supplier.findUnique({ where: { id: supplierId }, select: { id: true, code: true, name: true, bankAccount: true, paymentTermDays: true } });
    if (!supplier) throw new NotFoundException('Không có nhà cung cấp');
    const db = this.prisma as unknown as Prisma.TransactionClient;
    const [position, invoices, invoiceCount, payments] = await Promise.all([supplierPositionTx(db, supplierId), unpaidInvoicesTx(db, supplierId, propertyId), unpaidInvoiceCountTx(db, supplierId, propertyId), openPaymentsTx(db, supplierId)]);
    // Số dư sổ cái và tổng hoá đơn chưa trả chỉ có nghĩa khi tính toàn công ty (khoản chi ghi ở văn phòng công ty trả được hoá đơn
    // của cơ sở), nên chỉ người có quyền sổ sách toàn công ty mới thấy. Người chỉ có quyền ở một cơ sở thấy hoá đơn, chứng từ của cơ
    // sở mình và một con số: tiền đã trả chưa gắn hoá đơn, để không trả trùng khoản đã được trả ở nơi khác.
    const all = this.chainWide(u);
    return {
      supplier,
      ledgerBalance: all ? position.balance : null,
      unpaidTotal: all ? position.unpaidTotal : null,
      retentionOnPaid: all ? position.retentionOnPaid : null,
      /** sổ cái còn công nợ không có hoá đơn trong phần mềm (số dư đầu kỳ, mua tài sản ghi nợ, tiền giữ lại đã đến hạn) */
      unbilled: all ? (position.unlinked < 0n ? -position.unlinked : 0n) : null,
      unlinked: position.unlinked > 0n ? position.unlinked : 0n,
      threshold: noncashThreshold(),
      invoices,
      /** tổng số hoá đơn chưa trả theo cơ sở đang lọc; lớn hơn invoices.length là danh sách đã bị cắt */
      invoiceCount,
      payments: propertyId ? payments.filter((p) => p.propertyId === propertyId) : payments,
    };
  }

  /** Người dùng có quyền sổ sách toàn công ty (xem được số liệu của mọi cơ sở) */
  private chainWide(u: AuthUser) {
    try {
      this.acc.assertScope(u, undefined);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Trả nhà cung cấp: Nợ 331 (NCC), Có 111/112.
   * Có chỉ định hoá đơn (`purchaseInvoiceIds`): số tiền phải bằng đúng tổng các hoá đơn đó (trừ tiền giữ lại bảo hành chưa đến hạn),
   * hoá đơn chưa từng được trả, và các hoá đơn được ghi "đã trả" bằng chứng từ này. Sổ cái cho thấy nhà cung cấp đang có tiền đã
   * trả chưa gắn hoá đơn thì phải xác nhận (dấu hiệu trả trùng). Không chỉ định hoá đơn: khoản trả trước, trả một phần, trả tiền
   * giữ lại bảo hành hoặc công nợ không có hoá đơn trong phần mềm; không hoá đơn nào được đánh dấu.
   * Thu tiền đối tác không ghi ở đây nữa: lập phiếu thu ở Công nợ phải thu (ArService.createReceipt) để hoá đơn công nợ được
   * cấn trừ. Ghi thẳng Có 131 ở đây thì sổ cái về 0 nhưng hoá đơn vẫn mở: hạn mức, nhắc nợ, khoá tín dụng, sao kê đều tính sai.
   */
  async settle(dto: SettlementDto, u: AuthUser) {
    if (dto.partnerType === 'AGENT') throw new ConflictException({ code: 'AR_RECEIPT_ONLY', message: 'Thu tiền đối tác lập bằng phiếu thu ở màn hình Công nợ phải thu, thẻ Thu tiền, cấn trừ, để hoá đơn công nợ được cấn. Khung này chỉ còn dùng để trả nhà cung cấp.' });
    this.acc.assertScope(u, dto.propertyId);
    const amount = BigInt(dto.amount);
    const name = (await this.prisma.supplier.findUnique({ where: { id: dto.partnerId } }))?.name;
    if (!name) throw new BadRequestException('Không có nhà cung cấp');
    const cash = CASH[dto.method];
    const ids = [...new Set(dto.purchaseInvoiceIds ?? [])];
    const partner = { partnerType: dto.partnerType, partnerId: dto.partnerId };
    const id = await this.prisma.$transaction(async (tx) => {
      // khoá các hoá đơn được trả trước khi đọc: hai người cùng trả một hoá đơn thì người sau thấy "đã trả"
      if (ids.length) await tx.$queryRaw`SELECT id FROM purchase_invoices WHERE id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR UPDATE`;
      await this.assertPayable(tx, dto.partnerId, amount, ids);
      const picked = await this.assertPickedTx(tx, ids, u);
      if (picked.length) {
        if (amount !== picked.reduce((a, i) => a + i.payable, 0n)) throw this.amountMismatch(picked);
        // Sổ cái là gốc: tổng hoá đơn chưa trả lớn hơn số còn phải trả trên sổ cái nghĩa là đã có tiền trả mà chưa gắn hoá đơn.
        // Khoản đó có thể chính là tiền của các hoá đơn đang chọn (trả theo cách cũ, hoặc trả trước): hỏi lại trước khi trả lần nữa.
        const pos = await supplierPositionTx(tx, dto.partnerId);
        if (pos.unlinked > 0n && !dto.acknowledgeUnlinkedPayment)
          throw new ConflictException({
            code: 'SUPPLIER_HAS_UNLINKED_PAYMENT', unlinked: pos.unlinked.toString(),
            message: `Theo sổ cái (TK 331), ${name} đã được trả ${formatVnd(pos.unlinked)} mà chưa gắn hoá đơn nào${this.chainWide(u) ? `: tổng hoá đơn chưa trả là ${formatVnd(pos.unpaidTotal)} nhưng sổ cái chỉ còn phải trả ${formatVnd(pos.balance > 0n ? pos.balance : 0n)}` : ''}. Nếu khoản đó đã trả cho hoá đơn đang chọn thì dùng "Ghi nhận đã trả", không trả lần nữa. Vẫn trả thì xác nhận.`,
          });
      }
      const paid = this.checkNonCash(picked, dto.method, dto.nonCashPaymentRef, !!dto.acknowledgeCashNonDeductible);
      const description = dto.description?.trim() || (picked.length ? `Trả tiền ${name}: HĐ ${picked.map((i) => `${i.serial}/${i.invoiceNo}`).join(', ')}`.slice(0, 300) : `Trả tiền ${name}`);
      const e = await this.ledger.postTx(tx, {
        voucherType: dto.method === 'CASH' ? 'PC' : 'BN',
        postingDate: dto.postingDate as IsoDate,
        propertyId: dto.propertyId ?? null,
        description,
        counterparty: name,
        source: SRC_SETTLEMENT,
        actor: u.username,
        lines: [{ account: '331', debit: amount, description, ...partner }, { account: cash, credit: amount, description }],
      });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'gl.settlement', entity: 'gl_entry', entityId: e.id, after: { voucherNo: e.voucherNo, partner: name, amount, invoices: dto.purchaseInvoiceIds, nonCashPaymentRef: dto.nonCashPaymentRef ?? null, acknowledgeUnlinkedPayment: dto.acknowledgeUnlinkedPayment ?? undefined } });
      for (const p of paid) await this.markPaidTx(tx, p, dto.method, dto.nonCashPaymentRef ?? null, dto.postingDate as IsoDate, e.id, u);
      return e.id;
    });
    return { ...(await this.acc.entry(id)), paidInvoices: ids.length };
  }

  /**
   * Ghi nhận hoá đơn đã trả bằng một khoản chi đã ghi từ trước của đúng nhà cung cấp (khoản trả trước, khoản trả ghi theo cách cũ
   * không chỉ rõ hoá đơn, hoặc hoá đơn trả làm nhiều lần): hoá đơn được ghi "đã trả" theo ngày và hình thức của chứng từ đứng tên,
   * không ghi thêm tiền. Tổng hoá đơn ghi nhận không vượt số tiền đã trả chưa gắn hoá đơn tính theo sổ cái (supplierPositionTx):
   * sổ cái vẫn còn nợ đủ các hoá đơn đó thì chưa có khoản chi nào trả cho chúng. Hoá đơn từ ngưỡng vẫn theo quy định thanh toán
   * không dùng tiền mặt, tính theo hình thức của chứng từ đứng tên.
   */
  async attachInvoices(entryId: string, dto: AttachInvoicesDto, u: AuthUser) {
    const ids = [...new Set(dto.purchaseInvoiceIds)];
    const first = await this.prisma.purchaseInvoice.findUnique({ where: { id: ids[0] }, select: { supplierId: true, supplier: { select: { name: true } } } });
    if (!first) throw new BadRequestException('Có hoá đơn không tồn tại');
    const res = await this.prisma.$transaction(async (tx) => {
      // khoá chứng từ chi rồi mới đọc: hai người cùng ghi nhận vào một chứng từ thì người sau đọc số đã đổi
      await tx.$queryRaw`SELECT id FROM gl_entries WHERE id = ${entryId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM purchase_invoices WHERE id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR UPDATE`;
      const [pay] = await openPaymentsTx(tx, first.supplierId, entryId);
      if (!pay) throw new ConflictException({ code: 'PAYMENT_NOT_OPEN', message: 'Chứng từ này không đứng tên được: không phải khoản trả nhà cung cấp này, đã đảo, hoặc các hoá đơn đang ghi trả bằng nó đã đủ số tiền của chứng từ' });
      this.acc.assertScope(u, pay.propertyId ?? undefined);
      await this.assertInvoicesReady(tx, first.supplierId, ids);
      const picked = await this.assertPickedTx(tx, ids, u);
      const total = picked.reduce((a, i) => a + i.payable, 0n);
      const pos = await supplierPositionTx(tx, first.supplierId);
      const unlinked = pos.unlinked > 0n ? pos.unlinked : 0n;
      if (total > unlinked)
        throw new ConflictException({
          code: 'NOT_ENOUGH_UNLINKED', unlinked: unlinked.toString(),
          message: `Theo sổ cái (TK 331), ${first.supplier.name} mới có ${formatVnd(unlinked)} đã trả chưa gắn hoá đơn, ít hơn ${formatVnd(total)} của các hoá đơn đã chọn${this.chainWide(u) ? `: sổ cái còn phải trả ${formatVnd(pos.balance > 0n ? pos.balance : 0n)}, tổng hoá đơn chưa trả ${formatVnd(pos.unpaidTotal)}` : ''}. Trả phần còn thiếu trước, rồi ghi nhận.`,
        });
      const ref = dto.nonCashPaymentRef?.trim() || null;
      const paid = this.checkNonCash(picked, pay.method, ref, !!dto.acknowledgeCashNonDeductible);
      // Bút toán loại thuế (nếu có) ghi theo ngày chứng từ chi, cùng ngày với "đã trả", để tờ khai thuế và sổ cái tính cùng một kỳ.
      // Kỳ đó đã khoá sổ thì sổ cái từ chối: mở lại kỳ rồi ghi nhận.
      for (const p of paid) {
        await this.markPaidTx(tx, p, pay.method, ref, pay.date, entryId, u);
        await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'purchase_invoice.attach_payment', entity: 'purchase_invoice', entityId: p.id, sensitive: true, after: { invoice: `${p.serial}/${p.invoiceNo}`, total: p.total, voucherNo: pay.voucherNo, paidAt: pay.date, method: pay.method, nonCashPaymentRef: pay.method === 'BANK' ? ref : null } });
      }
      return { voucherNo: pay.voucherNo, date: pay.date, attached: paid.length, unlinked: unlinked - total };
    });
    return res;
  }

  /** Hoá đơn được chỉ định (đã khoá dòng): người dùng có quyền ở cơ sở của hoá đơn, hoá đơn chưa từng được trả. Trả về kèm số tiền trả được lúc này. */
  private async assertPickedTx(tx: Prisma.TransactionClient, ids: string[], u: AuthUser) {
    if (!ids.length) return [];
    const list = await tx.purchaseInvoice.findMany({ where: { id: { in: ids } }, select: { id: true, serial: true, invoiceNo: true, total: true, vat: true, expenseAccount: true, propertyId: true, supplierId: true, taxDeductibility: true, paidAt: true, paidEntryId: true, description: true }, orderBy: [{ invoiceDate: 'asc' }, { invoiceNo: 'asc' }] });
    for (const pid of new Set(list.map((i) => i.propertyId))) this.acc.assertScope(u, pid);
    const done = list.filter((i) => i.paidAt);
    if (done.length) {
      const vouchers = await tx.glEntry.findMany({ where: { id: { in: done.flatMap((i) => (i.paidEntryId ? [i.paidEntryId] : [])) } }, select: { id: true, voucherNo: true } });
      const no = new Map(vouchers.map((v) => [v.id, v.voucherNo]));
      throw new ConflictException({ code: 'ALREADY_PAID', message: `Hoá đơn đã ghi trả, bỏ chọn rồi thử lại: ${done.map((i) => `${i.serial}/${i.invoiceNo} trả ngày ${fromDbDate(i.paidAt!)}${i.paidEntryId && no.has(i.paidEntryId) ? ` (chứng từ ${no.get(i.paidEntryId)})` : ''}`).join('; ')}` });
    }
    const held = await retentionHeldTx(tx, ids);
    return list.map((i) => ({ ...i, retention: held.get(i.id) ?? 0n, payable: i.total - (held.get(i.id) ?? 0n) }));
  }

  private amountMismatch(picked: { payable: bigint; retention: bigint }[]) {
    const expected = picked.reduce((a, i) => a + i.payable, 0n);
    const retention = picked.reduce((a, i) => a + i.retention, 0n);
    return new BadRequestException({ code: 'AMOUNT_MISMATCH', expected: expected.toString(), message: `Số tiền trả phải bằng tổng các hoá đơn đã chọn: ${formatVnd(expected)}${retention > 0n ? ` (đã trừ ${formatVnd(retention)} tiền giữ lại bảo hành chưa đến hạn trả)` : ''}. Trả trước hoặc trả một phần thì không chọn hoá đơn.` });
  }

  // ------------------------------------------------------------ Phase 96: thanh toán không dùng tiền mặt

  /**
   * Hoá đơn từ ngưỡng (mặc định 5 triệu, gồm thuế) trả qua ngân hàng phải có số chứng từ ngân hàng; trả tiền mặt thì
   * người trả phải xác nhận việc mất khấu trừ thuế GTGT đầu vào và không được tính chi phí được trừ.
   */
  private checkNonCash<T extends { id: string; serial: string; invoiceNo: string; total: bigint }>(list: T[], method: 'CASH' | 'BANK', ref: string | null | undefined, acknowledgeCash: boolean): T[] {
    if (!list.length) return [];
    const big = list.filter((i) => deductibilityOnPay(i.total, method, ref, noncashThreshold()) !== 'NOT_REQUIRED');
    if (big.length && method === 'BANK' && (ref ?? '').trim().length < 4)
      throw new BadRequestException({ code: 'NON_CASH_REF_REQUIRED', message: `Hoá đơn từ ${noncashThreshold()} ₫ (${big.map((i) => `${i.serial}/${i.invoiceNo}`).join(', ')}) cần số chứng từ chuyển khoản để được khấu trừ thuế` });
    if (big.length && method === 'CASH' && !acknowledgeCash)
      throw new ConflictException({ code: 'CASH_NON_DEDUCTIBLE', message: `Trả tiền mặt hoá đơn từ ${noncashThreshold()} ₫ (${big.map((i) => `${i.serial}/${i.invoiceNo}`).join(', ')}): thuế GTGT đầu vào không được khấu trừ và không tính chi phí được trừ. Chuyển khoản hoặc xác nhận để tiếp tục.` });
    return list;
  }

  private async markPaidTx(tx: Prisma.TransactionClient, i: { id: string; serial: string; invoiceNo: string; total: bigint; vat: bigint; expenseAccount: string; propertyId: string; supplierId: string }, method: 'CASH' | 'BANK', ref: string | null, date: IsoDate, entryId: string, u: AuthUser) {
    const state = deductibilityOnPay(i.total, method, ref, noncashThreshold()) ?? 'PENDING_PAYMENT';
    await tx.purchaseInvoice.update({ where: { id: i.id }, data: { paidMethod: method, paidAt: toDbDate(date), paidEntryId: entryId, nonCashPaymentRef: method === 'BANK' ? ref?.trim() || null : null, taxDeductibility: state } });
    if (state === 'NON_DEDUCTIBLE_TAX_ADJUSTMENT') await this.nonDeductibleVatTx(tx, i, date, u);
  }

  /** Thuế GTGT đầu vào không được khấu trừ chuyển vào giá trị hàng / chi phí: Nợ TK của hoá đơn, Có 1331 */
  private async nonDeductibleVatTx(tx: Prisma.TransactionClient, i: { id: string; serial: string; invoiceNo: string; vat: bigint; expenseAccount: string; propertyId: string }, date: IsoDate, u: AuthUser) {
    if (i.vat > 0n) {
      const d = `Thuế GTGT không được khấu trừ (trả tiền mặt) HĐ ${i.serial}/${i.invoiceNo}`;
      // hoá đơn từng được trả rồi phiếu chi bị đảo: bút toán loại thuế cũ đã đảo, lần trả này ghi bút toán mới với số tham chiếu mới
      await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: date, propertyId: i.propertyId, description: d, source: SRC_NONCASH_VAT, sourceRef: await nextNonCashVatRefTx(tx, i.id), actor: u.username, lines: [{ account: i.expenseAccount, debit: i.vat, description: d }, { account: '1331', credit: i.vat, description: d }] });
    }
    await this.audit.log(tx, { actor: u.username, propertyId: i.propertyId, action: 'purchase_invoice.non_deductible', entity: 'purchase_invoice', entityId: i.id, after: { vat: i.vat, date }, sensitive: true });
  }

  /**
   * Bổ sung chứng từ chuyển khoản cho hoá đơn đã trả bằng một khoản chi không chỉ rõ hoá đơn (vẫn "Chờ thanh toán").
   * Chỉ cho hoá đơn chưa gắn khoản trả.
   */
  async attachNonCashRef(id: string, ref: string, paidAt: string, u: AuthUser) {
    const inv = await this.invoice(id);
    this.acc.assertScope(u, inv.propertyId);
    if (inv.status !== PurchaseInvoiceStatus.POSTED) throw new ConflictException('Hoá đơn đã huỷ');
    if (inv.taxDeductibility !== 'PENDING_PAYMENT') throw new ConflictException('Chỉ bổ sung chứng từ cho hoá đơn từ ngưỡng đang chờ thanh toán');
    if (ref.trim().length < 4) throw new BadRequestException('Số chứng từ chuyển khoản tối thiểu 4 ký tự');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.purchaseInvoice.updateMany({ where: { id, taxDeductibility: 'PENDING_PAYMENT' }, data: { paidMethod: 'BANK', paidAt: toDbDate(paidAt), nonCashPaymentRef: ref.trim(), taxDeductibility: 'DEDUCTIBLE' } });
      if (n.count !== 1) throw new ConflictException('Hoá đơn vừa được cập nhật');
      await this.audit.log(tx, { actor: u.username, propertyId: inv.propertyId, action: 'purchase_invoice.noncash_ref', entity: 'purchase_invoice', entityId: id, after: { ref: ref.trim(), paidAt }, sensitive: true });
    });
    return this.invoice(id);
  }

  // ------------------------------------------------------------ báo cáo công nợ

  /** Tên hiển thị của đối tượng công nợ */
  async partnerName(type: string | null, id: string | null): Promise<string | null> {
    const m = await this.partnerNames([{ partnerType: type, partnerId: id }]);
    return m.get(key({ partnerType: type, partnerId: id }))?.name ?? null;
  }

  private async partnerNames(keys: PartnerKey[]) {
    const ids = (t: string) => [...new Set(keys.filter((k) => k.partnerType === t && k.partnerId).map((k) => k.partnerId as string))];
    const uuid = (xs: string[]) => xs.filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const [agents, suppliers, employees, affiliates] = await Promise.all([
      this.prisma.salesAgent.findMany({ where: { id: { in: uuid(ids('AGENT')) } }, select: { id: true, code: true, name: true, paymentTermDays: true } }),
      this.prisma.supplier.findMany({ where: { id: { in: uuid(ids('SUPPLIER')) } }, select: { id: true, code: true, name: true, paymentTermDays: true } }),
      this.prisma.employee.findMany({ where: { id: { in: uuid(ids('EMPLOYEE')) } }, select: { id: true, code: true, fullName: true } }),
      // Phase 134: cộng tác viên giới thiệu (TK 331)
      this.prisma.affiliate.findMany({ where: { id: { in: uuid(ids('AFFILIATE')) } }, select: { id: true, code: true, name: true } }),
    ]);
    const out = new Map<string, { code: string; name: string; termDays: number }>();
    for (const a of agents) out.set(`AGENT:${a.id}`, { code: a.code, name: a.name, termDays: a.paymentTermDays });
    for (const s of suppliers) out.set(`SUPPLIER:${s.id}`, { code: s.code, name: s.name, termDays: s.paymentTermDays });
    for (const e of employees) out.set(`EMPLOYEE:${e.id}`, { code: e.code, name: e.fullName, termDays: 0 });
    for (const a of affiliates) out.set(`AFFILIATE:${a.id}`, { code: a.code, name: a.name, termDays: 0 });
    for (const k of keys) {
      if (out.has(key(k))) continue;
      if (!k.partnerType) out.set(key(k), { code: '', name: 'Khách lẻ / không theo dõi đối tượng', termDays: 0 });
      else if (k.partnerType === 'DEPOSIT') out.set(key(k), { code: k.partnerId ?? '', name: `Tiền cọc khách trả trước (sổ cọc ${k.partnerId ?? ''})`.trim(), termDays: 0 });
      else out.set(key(k), { code: k.partnerId ?? '', name: `${k.partnerType} ${k.partnerId ?? ''}`.trim(), termDays: 0 });
    }
    return out;
  }

  /** Bảng tổng hợp công nợ: đầu kỳ, phát sinh, cuối kỳ theo từng đối tượng của một tài khoản (gồm tài khoản con). */
  async partnerBalances(account: string, from: string, to: string, propertyId?: string) {
    const acct = await this.prisma.ledgerAccount.findUnique({ where: { code: account } });
    if (!acct) throw new NotFoundException('Không có tài khoản');
    const prop = propertyId ? Prisma.sql`AND property_id = ${propertyId}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{ partner_type: string | null; partner_id: string | null; ob: bigint; dr: bigint; cr: bigint }[]>`
      SELECT partner_type, partner_id,
             coalesce(sum(debit - credit) FILTER (WHERE posting_date < ${toDbDate(from)}::date), 0)::bigint AS ob,
             coalesce(sum(debit) FILTER (WHERE posting_date >= ${toDbDate(from)}::date), 0)::bigint AS dr,
             coalesce(sum(credit) FILTER (WHERE posting_date >= ${toDbDate(from)}::date), 0)::bigint AS cr
        FROM gl_lines
       WHERE account_code LIKE ${account + '%'} AND posting_date <= ${toDbDate(to)}::date ${prop}
       GROUP BY 1, 2`;
    const names = await this.partnerNames(rows.map((r) => ({ partnerType: r.partner_type, partnerId: r.partner_id })));
    const split = (n: bigint) => (n >= 0n ? { debit: n, credit: 0n } : { debit: 0n, credit: -n });
    const lines = rows
      .filter((r) => r.ob !== 0n || r.dr !== 0n || r.cr !== 0n)
      .map((r) => {
        const n = names.get(key({ partnerType: r.partner_type, partnerId: r.partner_id }))!;
        return { partnerType: r.partner_type ?? NO_PARTNER, partnerId: r.partner_id, code: n.code, name: n.name, opening: split(r.ob), period: { debit: r.dr, credit: r.cr }, closing: split(r.ob + r.dr - r.cr) };
      })
      .sort((a, b) => a.partnerType.localeCompare(b.partnerType) || a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
    const sum = (f: (l: (typeof lines)[number]) => bigint) => lines.reduce((x, l) => x + f(l), 0n);
    return {
      account: { code: acct.code, name: acct.name },
      from,
      to,
      lines,
      totals: {
        opening: { debit: sum((l) => l.opening.debit), credit: sum((l) => l.opening.credit) },
        period: { debit: sum((l) => l.period.debit), credit: sum((l) => l.period.credit) },
        closing: { debit: sum((l) => l.closing.debit), credit: sum((l) => l.closing.credit) },
      },
    };
  }

  /** Sổ chi tiết công nợ một đối tượng, số dư lũy kế theo bên phát sinh tăng của tài khoản. */
  async partnerLedger(account: string, from: string, to: string, partnerType: string | undefined, partnerId: string | undefined, propertyId?: string, opts: { all?: boolean } = {}) {
    const acct = await this.prisma.ledgerAccount.findUnique({ where: { code: account } });
    if (!acct) throw new NotFoundException('Không có tài khoản');
    const none = !partnerType || partnerType === NO_PARTNER;
    const where: Prisma.GlLineWhereInput = { accountCode: { startsWith: account }, propertyId, partnerType: none ? null : partnerType, partnerId: none ? null : partnerId ?? null };
    const book = await readBook(this.prisma, where, account, from, to, acct.normalSide, opts.all);
    const name = none ? 'Khách lẻ / không theo dõi đối tượng' : await this.partnerName(partnerType, partnerId ?? null);
    return {
      account: { code: acct.code, name: acct.name, normalSide: acct.normalSide },
      partner: { partnerType: partnerType ?? NO_PARTNER, partnerId: partnerId ?? null, name },
      from,
      to,
      ...book,
    };
  }

  /**
   * Phân tích tuổi nợ đến ngày asOf: phát sinh tăng được trừ dần bởi phát sinh giảm theo thứ tự cũ trước (FIFO),
   * phần còn lại tính quá hạn từ ngày chứng từ + hạn thanh toán của đối tượng.
   */
  async aging(account: '131' | '331', asOf: string, propertyId?: string) {
    const acct = await this.prisma.ledgerAccount.findUnique({ where: { code: account } });
    if (!acct) throw new NotFoundException('Không có tài khoản');
    const incSide = acct.normalSide === NormalSide.DEBIT ? 'debit' : 'credit';
    const lines = await this.prisma.glLine.findMany({
      where: { accountCode: { startsWith: account }, propertyId, postingDate: { lte: toDbDate(asOf) }, partnerType: { not: null } },
      select: { partnerType: true, partnerId: true, debit: true, credit: true, postingDate: true, entry: { select: { docDate: true } } },
      orderBy: [{ postingDate: 'asc' }, { id: 'asc' }],
    });
    const groups = new Map<string, { k: PartnerKey; items: { date: string; open: bigint }[]; decrease: bigint }>();
    for (const l of lines) {
      const k = { partnerType: l.partnerType, partnerId: l.partnerId };
      const g = groups.get(key(k)) ?? { k, items: [], decrease: 0n };
      const inc = l[incSide];
      const dec = l[incSide === 'debit' ? 'credit' : 'debit'];
      if (inc > 0n) g.items.push({ date: fromDbDate(l.entry.docDate), open: inc });
      g.decrease += dec;
      groups.set(key(k), g);
    }
    const names = await this.partnerNames([...groups.values()].map((g) => g.k));
    const BUCKETS = ['current', 'd1_30', 'd31_60', 'd61_90', 'over90'] as const;
    type Row = { partnerType: string; partnerId: string | null; code: string; name: string; termDays: number; balance: bigint; advance: bigint } & Record<(typeof BUCKETS)[number], bigint>;
    const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
    const rows: Row[] = [];
    for (const g of groups.values()) {
      const n = names.get(key(g.k))!;
      let dec = g.decrease;
      const row: Row = { partnerType: g.k.partnerType as string, partnerId: g.k.partnerId, code: n.code, name: n.name, termDays: n.termDays, balance: 0n, advance: 0n, current: 0n, d1_30: 0n, d31_60: 0n, d61_90: 0n, over90: 0n };
      for (const it of g.items) {
        const used = dec < it.open ? dec : it.open;
        dec -= used;
        const open = it.open - used;
        if (open === 0n) continue;
        const late = days(addDays(it.date as IsoDate, n.termDays), asOf);
        const b = late <= 0 ? 'current' : late <= 30 ? 'd1_30' : late <= 60 ? 'd31_60' : late <= 90 ? 'd61_90' : 'over90';
        row[b] += open;
        row.balance += open;
      }
      row.advance = dec; // trả/thu trước vượt số nợ
      if (row.balance !== 0n || row.advance !== 0n) rows.push(row);
    }
    rows.sort((a, b) => (b.balance > a.balance ? 1 : b.balance < a.balance ? -1 : a.name.localeCompare(b.name)));
    const total = Object.fromEntries((['current', 'd1_30', 'd31_60', 'd61_90', 'over90', 'balance', 'advance'] as const).map((b) => [b, rows.reduce((x, r) => x + r[b], 0n)]));
    return { account: { code: acct.code, name: acct.name }, asOf, rows, total };
  }
}
