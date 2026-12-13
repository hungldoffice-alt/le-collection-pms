import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CapexMilestoneStatus, NormalSide, Prisma, PurchaseInvoiceStatus, PurchaseMatchStatus } from '@lc/db';
import { addDays, deductibilityOnCreate, deductibilityOnPay, fromDbDate, NONCASH_THRESHOLD_VND, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from './accounting.service';
import { ApproveVarianceDto, CancelInvoiceDto, PurchaseInvoiceDto, SettlementDto, SupplierDto, UpdateSupplierDto } from './dto';
import { matchManualInvoiceTx, readyForPayment } from './three-way-match';
import { LedgerService } from './ledger.service';

/** Tài khoản được ghi Nợ từ hoá đơn mua vào: vật tư, hàng hoá, TSCĐ, XDCB, chi phí trả trước, chi phí SXKD, chi phí khác. */
const PURCHASE_PREFIXES = ['152', '153', '154', '156', '211', '213', '241', '242', '621', '622', '627', '632', '641', '642', '811'];
const CASH = { CASH: '1111', BANK: '1121' } as const;
export const NO_PARTNER = 'NONE';

/** Phase 96: ngưỡng hoá đơn mua vào phải thanh toán không dùng tiền mặt (VND, gồm thuế). Đổi bằng TAX_NONCASH_THRESHOLD_VND. */
export const noncashThreshold = () => (process.env.TAX_NONCASH_THRESHOLD_VND ? BigInt(process.env.TAX_NONCASH_THRESHOLD_VND) : NONCASH_THRESHOLD_VND);
export const SRC_NONCASH_VAT = 'NONCASH_VAT';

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

  invoices(from: string, to: string, propertyId?: string, supplierId?: string) {
    return this.prisma.purchaseInvoice.findMany({
      where: { postingDate: { gte: toDbDate(from), lte: toDbDate(to) }, propertyId, supplierId },
      include: { supplier: { select: { code: true, name: true, taxCode: true } } },
      orderBy: [{ postingDate: 'asc' }, { createdAt: 'asc' }],
      take: 2000,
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
        source: 'PURCHASE',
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

  /**
   * Chặn trả NCC khi còn hoá đơn lệch chưa duyệt: khoản trả không vượt công nợ 331 của NCC trừ tổng hoá đơn đang lệch.
   * Nếu chỉ định hoá đơn được trả thì mọi hoá đơn đó phải sẵn sàng thanh toán.
   */
  private async assertPayable(tx: Prisma.TransactionClient, supplierId: string, amount: bigint, invoiceIds?: string[]) {
    if (invoiceIds?.length) {
      const list = await tx.purchaseInvoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, serial: true, invoiceNo: true, supplierId: true, status: true, matchStatus: true } });
      if (list.length !== new Set(invoiceIds).size) throw new BadRequestException('Có hoá đơn không tồn tại');
      for (const i of list) {
        if (i.supplierId !== supplierId) throw new BadRequestException(`Hoá đơn ${i.serial}/${i.invoiceNo} của nhà cung cấp khác`);
        if (!readyForPayment(i)) throw new ConflictException(`Hoá đơn ${i.serial}/${i.invoiceNo} ${i.status !== 'POSTED' ? 'đã huỷ' : 'lệch đối chiếu PO / nhập kho, chờ quản lý duyệt chênh lệch'}`);
      }
      // Phase 85: hoá đơn nhà thầu gắn mốc công trình chưa nghiệm thu
      const pend = await tx.capexMilestone.findFirst({ where: { purchaseInvoiceId: { in: invoiceIds }, status: CapexMilestoneStatus.PENDING }, select: { name: true, project: { select: { code: true } } } });
      if (pend) throw new ConflictException(`Hoá đơn gắn mốc "${pend.name}" của dự án ${pend.project.code} chưa có biên bản nghiệm thu: chưa trả được`);
    }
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

  /** Huỷ hoá đơn đã nhập: lập bút toán đảo ở ngày chỉ định (kỳ cũ đã khoá thì ghi vào kỳ đang mở). */
  async cancelInvoice(id: string, dto: CancelInvoiceDto, u: AuthUser) {
    const inv = await this.invoice(id);
    this.acc.assertScope(u, inv.propertyId);
    if (inv.status === PurchaseInvoiceStatus.CANCELLED) throw new ConflictException('Hoá đơn đã huỷ');
    if (inv.stockDocId) throw new ConflictException('Hoá đơn ghi từ phiếu nhập kho: huỷ phiếu nhập ở phân hệ Kho để trả hàng và đảo bút toán');
    if (dto.postingDate < fromDbDate(inv.postingDate)) throw new BadRequestException('Ngày huỷ không trước ngày ghi sổ hoá đơn');
    await this.prisma.$transaction(async (tx) => {
      const r = await this.ledger.reverseTx(tx, inv.glEntryId as string, dto.postingDate as IsoDate, `huỷ hoá đơn ${inv.serial}/${inv.invoiceNo}: ${dto.reason}`, u.username);
      const n = await tx.purchaseInvoice.updateMany({ where: { id, status: PurchaseInvoiceStatus.POSTED }, data: { status: PurchaseInvoiceStatus.CANCELLED, cancelEntryId: r.id, cancelReason: dto.reason } });
      if (n.count !== 1) throw new ConflictException('Hoá đơn đã huỷ');
      await this.audit.log(tx, { actor: u.username, propertyId: inv.propertyId, action: 'purchase_invoice.cancel', entity: 'purchase_invoice', entityId: id, after: { reason: dto.reason, reversal: r.voucherNo }, sensitive: true });
    });
    return this.invoice(id);
  }

  // ------------------------------------------------------------ thu / trả công nợ

  /** Thu tiền đối tác: Nợ 111/112, Có 131 (đối tác). Trả nhà cung cấp: Nợ 331 (NCC), Có 111/112. */
  async settle(dto: SettlementDto, u: AuthUser) {
    this.acc.assertScope(u, dto.propertyId);
    const amount = BigInt(dto.amount);
    const p = dto.partnerType === 'AGENT' ? await this.prisma.salesAgent.findUnique({ where: { id: dto.partnerId } }) : await this.prisma.supplier.findUnique({ where: { id: dto.partnerId } });
    const name = p?.name;
    if (!name) throw new BadRequestException('Không có đối tượng công nợ');
    const cash = CASH[dto.method];
    const receive = dto.partnerType === 'AGENT';
    const voucherType = receive ? (dto.method === 'CASH' ? 'PT' : 'BC') : dto.method === 'CASH' ? 'PC' : 'BN';
    const description = dto.description?.trim() || (receive ? `Thu tiền công nợ ${name}` : `Trả tiền ${name}`);
    const partner = { partnerType: dto.partnerType, partnerId: dto.partnerId };
    const id = await this.prisma.$transaction(async (tx) => {
      if (!receive) await this.assertPayable(tx, dto.partnerId, amount, dto.purchaseInvoiceIds);
      const paid = receive ? [] : await this.checkNonCash(tx, dto);
      const e = await this.ledger.postTx(tx, {
        voucherType,
        postingDate: dto.postingDate as IsoDate,
        propertyId: dto.propertyId ?? null,
        description,
        counterparty: name,
        source: 'SETTLEMENT',
        actor: u.username,
        lines: receive
          ? [{ account: cash, debit: amount, description }, { account: '131', credit: amount, description, ...partner }]
          : [{ account: '331', debit: amount, description, ...partner }, { account: cash, credit: amount, description }],
      });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'gl.settlement', entity: 'gl_entry', entityId: e.id, after: { voucherNo: e.voucherNo, partner: name, amount, invoices: dto.purchaseInvoiceIds, nonCashPaymentRef: dto.nonCashPaymentRef ?? null } });
      for (const p of paid) await this.markPaidTx(tx, p, dto.method, dto.nonCashPaymentRef ?? null, dto.postingDate as IsoDate, e.id, u);
      return e.id;
    });
    return this.acc.entry(id);
  }

  // ------------------------------------------------------------ Phase 96: thanh toán không dùng tiền mặt

  /**
   * Hoá đơn từ ngưỡng (mặc định 5 triệu, gồm thuế) trả qua ngân hàng phải có số chứng từ ngân hàng; trả tiền mặt thì
   * người trả phải xác nhận việc mất khấu trừ thuế GTGT đầu vào và không được tính chi phí được trừ.
   */
  private async checkNonCash(tx: Prisma.TransactionClient, dto: SettlementDto) {
    if (!dto.purchaseInvoiceIds?.length) return [];
    const list = await tx.purchaseInvoice.findMany({ where: { id: { in: dto.purchaseInvoiceIds } }, select: { id: true, serial: true, invoiceNo: true, total: true, vat: true, expenseAccount: true, propertyId: true, supplierId: true, taxDeductibility: true, paidEntryId: true, description: true } });
    const big = list.filter((i) => deductibilityOnPay(i.total, dto.method, dto.nonCashPaymentRef, noncashThreshold()) !== 'NOT_REQUIRED');
    if (big.length && dto.method === 'BANK' && (dto.nonCashPaymentRef ?? '').trim().length < 4)
      throw new BadRequestException({ code: 'NON_CASH_REF_REQUIRED', message: `Hoá đơn từ ${noncashThreshold()} ₫ (${big.map((i) => `${i.serial}/${i.invoiceNo}`).join(', ')}) cần số chứng từ chuyển khoản để được khấu trừ thuế` });
    if (big.length && dto.method === 'CASH' && !dto.acknowledgeCashNonDeductible)
      throw new ConflictException({ code: 'CASH_NON_DEDUCTIBLE', message: `Trả tiền mặt hoá đơn từ ${noncashThreshold()} ₫ (${big.map((i) => `${i.serial}/${i.invoiceNo}`).join(', ')}): thuế GTGT đầu vào không được khấu trừ và không tính chi phí được trừ. Chuyển khoản hoặc xác nhận để tiếp tục.` });
    return list.filter((i) => !i.paidEntryId);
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
      await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: date, propertyId: i.propertyId, description: d, source: SRC_NONCASH_VAT, sourceRef: `NCVAT:${i.id}`, actor: u.username, lines: [{ account: i.expenseAccount, debit: i.vat, description: d }, { account: '1331', credit: i.vat, description: d }] });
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
  async partnerLedger(account: string, from: string, to: string, partnerType: string | undefined, partnerId: string | undefined, propertyId?: string) {
    const acct = await this.prisma.ledgerAccount.findUnique({ where: { code: account } });
    if (!acct) throw new NotFoundException('Không có tài khoản');
    const none = !partnerType || partnerType === NO_PARTNER;
    const where: Prisma.GlLineWhereInput = { accountCode: { startsWith: account }, propertyId, partnerType: none ? null : partnerType, partnerId: none ? null : partnerId ?? null };
    const ob = await this.prisma.glLine.aggregate({ where: { ...where, postingDate: { lt: toDbDate(from) } }, _sum: { debit: true, credit: true } });
    const lines = await this.prisma.glLine.findMany({
      where: { ...where, postingDate: { gte: toDbDate(from), lte: toDbDate(to) } },
      include: { entry: { select: { id: true, voucherNo: true, docDate: true, description: true, lines: { select: { accountCode: true, debit: true, credit: true } } } } },
      orderBy: [{ postingDate: 'asc' }, { entry: { voucherNo: 'asc' } }, { lineNo: 'asc' }],
      take: 5000,
    });
    const sign = acct.normalSide === NormalSide.DEBIT ? 1n : -1n;
    let bal = ((ob._sum.debit ?? 0n) - (ob._sum.credit ?? 0n)) * sign;
    const opening = bal;
    const rows = lines.map((l) => {
      bal += (l.debit - l.credit) * sign;
      const mine = l.debit > 0n ? 'debit' : 'credit';
      const contra = [...new Set(l.entry.lines.filter((x) => !x.accountCode.startsWith(account) && x[mine === 'debit' ? 'credit' : 'debit'] > 0n).map((x) => x.accountCode))];
      return { date: fromDbDate(l.postingDate), voucherNo: l.entry.voucherNo, entryId: l.entry.id, docDate: fromDbDate(l.entry.docDate), description: l.description ?? l.entry.description, contra, debit: l.debit, credit: l.credit, balance: bal };
    });
    const name = none ? 'Khách lẻ / không theo dõi đối tượng' : await this.partnerName(partnerType, partnerId ?? null);
    return {
      account: { code: acct.code, name: acct.name, normalSide: acct.normalSide },
      partner: { partnerType: partnerType ?? NO_PARTNER, partnerId: partnerId ?? null, name },
      from,
      to,
      opening,
      rows,
      totals: { debit: rows.reduce((a, r) => a + r.debit, 0n), credit: rows.reduce((a, r) => a + r.credit, 0n) },
      closing: bal,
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
