import { matchReceiptInvoiceTx } from '../accounting/three-way-match';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, PurchaseInvoiceStatus, Role, StockDocStatus, StockDocType, VoucherType } from '@lc/db';
import { addDays, deductibilityOnCreate, fmtDate, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { noncashThreshold } from '../accounting/payables.service';
import { reverseNonCashVatTx } from '../accounting/purchase-payment';
import { AuthUser, can } from '../auth/auth.types';
import { LedgerService, type PostLine } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { INVENTORY_ACCOUNTS, ISSUE_PREFIXES, type CancelDocDto, type StockDocDto, type StockItemDto, type UpdateStockItemDto, type WarehouseDto } from './dto';

import { lotConsume, lotReceive, lotReverse } from './lots';
import { PriceGuardService } from './price-guard';
const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

/** Thủ kho, kế toán, quản lý: nhập/xuất/chuyển/kiểm kê */
export const STORE_ROLES: Role[] = [Role.STOREKEEPER, Role.ACCOUNTANT, Role.MANAGER];
/** Xem tồn kho: thêm các bộ phận dùng hàng */
export const STOCK_VIEW_ROLES: Role[] = [...STORE_ROLES, Role.FNB, Role.HOUSEKEEPING, Role.SPA, Role.FRONT_OFFICE];

const PREFIX: Record<StockDocType, string> = { RECEIPT: 'NK', ISSUE: 'XK', TRANSFER: 'CK', COUNT: 'KK' };
const CREDIT: Record<string, { account: string; voucher: VoucherType }> = { SUPPLIER: { account: '331', voucher: 'TH' }, CASH: { account: '1111', voucher: 'PC' }, BANK: { account: '1121', voucher: 'BN' } };
/** Kiểm kê: thiếu chờ xử lý / thừa chờ giải quyết */
const SHORTAGE = '1381';
const SURPLUS = '3388';

/** Giá trị xuất theo bình quân gia quyền di động; xuất hết thì lấy trọn giá trị còn lại để không dư số lẻ. */
export function avgValue(balQty: Dec, balValue: bigint, qty: Dec): bigint {
  if (qty.gte(balQty)) return balValue;
  if (balQty.isZero()) return 0n;
  return BigInt(new D(balValue.toString()).mul(qty).div(balQty).toFixed(0, D.ROUND_HALF_UP));
}

type Line = { itemId: string; qty: Dec; unitCost: bigint; amount: bigint; freightValue?: bigint; systemQty?: Dec; countedQty?: Dec; poLineId?: string; lotNo?: string | null; expiryDate?: string | null };
/**
 * Phase 174: nhận hàng của lô hàng ghép đã đi đường: `goods` = giá trị hàng đã ghi Nợ 151 / Có 331 lúc tàu chạy (ghi Có 151 thay vì 331),
 * `freight` = cước + phí phân bổ theo dòng đơn mua (khoá poLineId, vào giá nhập, ghi Có 151). Thuế GTGT trên hoá đơn vẫn ghi Có 331.
 */
export type TransitReceipt = { goods: bigint; freight: Map<string, bigint> };

/**
 * Kho theo Smile BO: danh mục vật tư, nhiều kho theo cơ sở/bộ phận, phiếu nhập/xuất/chuyển/kiểm kê, thẻ kho.
 * Giá xuất bình quân gia quyền di động. Mỗi phiếu ghi tồn kho và sổ cái trong cùng một transaction:
 * nhập Nợ 152/153/156 + 1331 / Có 331 (hoặc 111, 112); xuất Nợ 632/641/642/242 / Có 152…; kiểm kê thiếu Nợ 1381, thừa Có 3388.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    @Optional() private readonly price?: PriceGuardService,
  ) {}

  assert(u: AuthUser, propertyId: string, roles = STORE_ROLES) {
    if (!can(u, roles, propertyId)) throw new ForbiddenException(`Bạn không có quyền kho tại ${propertyId}`);
  }

  /** Cơ sở người dùng được xem kho; null = toàn chuỗi */
  private visible(u: AuthUser, roles = STOCK_VIEW_ROLES): string[] | null {
    if (u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || roles.includes(r.role) || r.role === Role.VIEWER))) return null;
    return [...new Set(u.roles.filter((r) => r.propertyId && (roles.includes(r.role) || r.role === Role.ADMIN || r.role === Role.VIEWER)).map((r) => r.propertyId as string))];
  }
  private scopeWhere(u: AuthUser, propertyId?: string) {
    const v = this.visible(u);
    if (propertyId) {
      if (v && !v.includes(propertyId)) throw new ForbiddenException(`Bạn không xem được kho tại ${propertyId}`);
      return propertyId;
    }
    return v ? { in: v } : undefined;
  }

  // ------------------------------------------------------------ danh mục

  items(all = false) {
    return this.prisma.stockItem.findMany({ where: all ? {} : { isActive: true }, orderBy: [{ group: 'asc' }, { code: 'asc' }] });
  }

  async createItem(dto: StockItemDto, u: AuthUser) {
    if (!u.roles.some((r) => r.role === Role.ADMIN || STORE_ROLES.includes(r.role))) throw new ForbiddenException('Chỉ thủ kho, kế toán, quản lý tạo mã hàng');
    if (await this.prisma.stockItem.findUnique({ where: { code: dto.code } })) throw new ConflictException(`Mã hàng ${dto.code} đã có`);
    await this.assertExpense(dto.expenseAccount ?? '632');
    return this.prisma.$transaction(async (tx) => {
      const i = await tx.stockItem.create({ data: { ...dto, reorderLevel: dto.reorderLevel ? new D(dto.reorderLevel) : null, parPerOccRoom: dto.parPerOccRoom ? new D(dto.parPerOccRoom) : null } });
      await this.audit.log(tx, { actor: u.username, action: 'stock_item.create', entity: 'stock_item', entityId: i.id, after: i });
      return i;
    });
  }

  async updateItem(id: string, dto: UpdateStockItemDto, u: AuthUser) {
    if (!u.roles.some((r) => r.role === Role.ADMIN || STORE_ROLES.includes(r.role))) throw new ForbiddenException('Chỉ thủ kho, kế toán, quản lý sửa mã hàng');
    const before = await this.prisma.stockItem.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có mã hàng');
    if (dto.expenseAccount) await this.assertExpense(dto.expenseAccount);
    return this.prisma.$transaction(async (tx) => {
      const i = await tx.stockItem.update({ where: { id }, data: { ...dto, reorderLevel: dto.reorderLevel === undefined ? undefined : dto.reorderLevel === null ? null : new D(dto.reorderLevel), parPerOccRoom: dto.parPerOccRoom === undefined ? undefined : dto.parPerOccRoom === null ? null : new D(dto.parPerOccRoom) } });
      await this.audit.log(tx, { actor: u.username, action: 'stock_item.update', entity: 'stock_item', entityId: id, before, after: i });
      return i;
    });
  }

  private async assertExpense(code: string) {
    if (!ISSUE_PREFIXES.some((p) => code.startsWith(p))) throw new BadRequestException(`TK chi phí khi xuất phải thuộc nhóm ${ISSUE_PREFIXES.join(', ')}`);
    const a = await this.prisma.ledgerAccount.findUnique({ where: { code } });
    if (!a?.isPostable || !a.isActive) throw new BadRequestException(`TK ${code} không có hoặc là tài khoản tổng hợp`);
  }

  warehouses(u: AuthUser, propertyId?: string) {
    return this.prisma.warehouse.findMany({ where: { propertyId: this.scopeWhere(u, propertyId) }, orderBy: [{ propertyId: 'asc' }, { code: 'asc' }] });
  }

  async createWarehouse(dto: WarehouseDto, u: AuthUser) {
    this.assert(u, dto.propertyId, [Role.ACCOUNTANT, Role.MANAGER]);
    if (await this.prisma.warehouse.findUnique({ where: { code: dto.code } })) throw new ConflictException(`Mã kho ${dto.code} đã có`);
    return this.prisma.$transaction(async (tx) => {
      const w = await tx.warehouse.create({ data: dto });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'warehouse.create', entity: 'warehouse', entityId: w.id, after: w });
      return w;
    });
  }

  // ------------------------------------------------------------ tồn kho, thẻ kho

  async balances(u: AuthUser, propertyId?: string, warehouseId?: string) {
    const rows = await this.prisma.stockBalance.findMany({
      where: { warehouseId, warehouse: { propertyId: this.scopeWhere(u, propertyId) }, OR: [{ qty: { gt: 0 } }, { value: { not: 0n } }, { item: { reorderLevel: { not: null } } }] },
      include: { item: true, warehouse: { select: { code: true, name: true, propertyId: true } } },
      orderBy: [{ warehouseId: 'asc' }],
    });
    return rows
      .map((b) => ({
        warehouseId: b.warehouseId,
        warehouse: b.warehouse,
        item: { id: b.item.id, code: b.item.code, name: b.item.name, unit: b.item.unit, group: b.item.group, reorderLevel: b.item.reorderLevel },
        qty: b.qty,
        value: b.value,
        avgCost: b.qty.isZero() ? '0' : new D(b.value.toString()).div(b.qty).toFixed(0),
        low: b.item.reorderLevel !== null && b.qty.lte(b.item.reorderLevel),
      }))
      .sort((a, b) => a.warehouse.code.localeCompare(b.warehouse.code) || a.item.code.localeCompare(b.item.code));
  }

  async card(u: AuthUser, warehouseId: string, itemId: string, from: string, to: string) {
    const w = await this.prisma.warehouse.findUnique({ where: { id: warehouseId } });
    if (!w) throw new NotFoundException('Không có kho');
    this.scopeWhere(u, w.propertyId);
    const item = await this.prisma.stockItem.findUnique({ where: { id: itemId } });
    if (!item) throw new NotFoundException('Không có mã hàng');
    const before = await this.prisma.stockMove.findFirst({ where: { warehouseId, itemId, moveDate: { lt: toDbDate(from) } }, orderBy: [{ moveDate: 'desc' }, { createdAt: 'desc' }] });
    const moves = await this.prisma.stockMove.findMany({
      where: { warehouseId, itemId, moveDate: { gte: toDbDate(from), lte: toDbDate(to) } },
      include: { doc: { select: { docNo: true, type: true, description: true, status: true } } },
      orderBy: [{ moveDate: 'asc' }, { createdAt: 'asc' }],
    });
    return {
      warehouse: { id: w.id, code: w.code, name: w.name },
      item,
      opening: { qty: before?.balanceQty ?? new D(0), value: before?.balanceValue ?? 0n },
      moves: moves.map((m) => ({ ...m, moveDate: fromDbDate(m.moveDate) })),
    };
  }

  // ------------------------------------------------------------ phiếu kho

  docs(u: AuthUser, q: { propertyId?: string; from: string; to: string; type?: StockDocType }) {
    return this.prisma.stockDoc.findMany({
      where: { propertyId: this.scopeWhere(u, q.propertyId), docDate: { gte: toDbDate(q.from), lte: toDbDate(q.to) }, type: q.type },
      include: { supplier: { select: { code: true, name: true } }, _count: { select: { lines: true } } },
      orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });
  }

  async doc(u: AuthUser, id: string) {
    const d = await this.prisma.stockDoc.findUnique({
      where: { id },
      include: { supplier: { select: { code: true, name: true, taxCode: true } }, purchaseOrder: { select: { id: true, orderNo: true } }, lines: { orderBy: { lineNo: 'asc' }, include: { item: { select: { code: true, name: true, unit: true } } } } },
    });
    if (!d) throw new NotFoundException('Không có phiếu kho');
    this.scopeWhere(u, d.propertyId);
    const [gl, cancel, wh, toWh] = await Promise.all([
      d.glEntryId ? this.prisma.glEntry.findUnique({ where: { id: d.glEntryId }, select: { voucherNo: true } }) : null,
      d.cancelEntryId ? this.prisma.glEntry.findUnique({ where: { id: d.cancelEntryId }, select: { voucherNo: true } }) : null,
      this.prisma.warehouse.findUnique({ where: { id: d.warehouseId }, select: { code: true, name: true } }),
      d.toWarehouseId ? this.prisma.warehouse.findUnique({ where: { id: d.toWarehouseId }, select: { code: true, name: true } }) : null,
    ]);
    return { ...d, docDate: fromDbDate(d.docDate), invoiceDate: d.invoiceDate ? fromDbDate(d.invoiceDate) : null, voucherNo: gl?.voucherNo ?? null, cancelVoucherNo: cancel?.voucherNo ?? null, warehouse: wh, toWarehouse: toWh };
  }

  async createDoc(dto: StockDocDto, u: AuthUser) {
    // Phase 135: phiếu nhập trực tiếp từ nhà cung cấp cũng qua chặn giá (vượt trần / tăng quá ngưỡng cần lần duyệt còn dùng được)
    let holds: string[] = [];
    if (dto.type === 'RECEIPT' && dto.supplierId && this.price) {
      const wh = await this.prisma.warehouse.findUnique({ where: { id: dto.warehouseId }, select: { propertyId: true, property: { select: { businessDate: true } } } });
      if (wh) {
        this.assert(u, wh.propertyId);
        holds = await this.price.assertDirectReceipt({ propertyId: wh.propertyId, supplierId: dto.supplierId, lines: dto.lines.map((l) => ({ itemId: l.itemId, unitPrice: BigInt(l.unitPrice ?? '0') })), asOf: dto.docDate?.slice(0, 10) ?? fromDbDate(wh.property.businessDate), actor: u.username });
      }
    }
    const id = await this.prisma.$transaction(async (tx) => {
      const docId = await this.postDocTx(tx, dto, u);
      await this.price?.consumeTx(tx, holds, docId);
      return docId;
    }, { timeout: 20_000 });
    return this.doc(u, id);
  }

  /** Lập và ghi một phiếu kho trong transaction của nghiệp vụ gọi (nhận hàng theo PO cũng đi qua đây). Trả id phiếu. */
  /** opts.toWarehouseTrusted: Phase 139, phiếu chuyển do cơ sở cho xác nhận đề xuất của cơ sở nhận (không cần quyền ở kho nhận) */
  async postDocTx(tx: Tx, dto: StockDocDto & { purchaseOrderId?: string }, u: AuthUser, opts?: { toWarehouseTrusted?: boolean; transit?: TransitReceipt }): Promise<string> {
    const wh = await tx.warehouse.findUnique({ where: { id: dto.warehouseId }, include: { property: { select: { businessDate: true } } } });
    if (!wh?.isActive) throw new BadRequestException('Kho không có hoặc đã ngừng');
    this.assert(u, wh.propertyId);
    const bd = fromDbDate(wh.property.businessDate);
    const docDate = (dto.docDate ?? bd) as IsoDate;
    if (docDate > bd) throw new BadRequestException(`Ngày phiếu không sau ngày kinh doanh ${bd}`);
    if (docDate < addDays(bd, -62)) throw new BadRequestException('Ngày phiếu quá cũ (hơn 2 tháng trước ngày kinh doanh)');

    let toWh: { id: string; propertyId: string; isActive: boolean; name: string } | null = null;
    if (dto.type === 'TRANSFER') {
      if (!dto.toWarehouseId || dto.toWarehouseId === dto.warehouseId) throw new BadRequestException('Chọn kho nhận khác kho xuất');
      toWh = await tx.warehouse.findUnique({ where: { id: dto.toWarehouseId } });
      if (!toWh?.isActive) throw new BadRequestException('Kho nhận không có hoặc đã ngừng');
      if (!opts?.toWarehouseTrusted) this.assert(u, toWh.propertyId);
    }

    const itemIds = [...new Set(dto.lines.map((l) => l.itemId))];
    if (itemIds.length !== dto.lines.length) throw new BadRequestException('Mỗi mặt hàng chỉ một dòng trên phiếu');
    const items = new Map((await tx.stockItem.findMany({ where: { id: { in: itemIds } } })).map((i) => [i.id, i]));
    for (const l of dto.lines) {
      const it = items.get(l.itemId);
      if (!it) throw new BadRequestException('Có mặt hàng không tồn tại');
      if (!it.isActive && dto.type !== 'COUNT') throw new BadRequestException(`${it.code} đã ngừng sử dụng`);
      if (dto.type !== 'COUNT' && new D(l.qty).lte(0)) throw new BadRequestException(`${it.code}: số lượng phải lớn hơn 0`);
    }

    const docNo = await this.nextNo(tx, PREFIX[dto.type], docDate);
    const doc = await tx.stockDoc.create({
      data: { docNo, type: dto.type, propertyId: wh.propertyId, warehouseId: wh.id, toWarehouseId: toWh?.id ?? null, docDate: toDbDate(docDate), description: dto.description.trim(), purchaseOrderId: dto.purchaseOrderId ?? null, usaliDept: dto.usaliDept ?? wh.usaliDept, createdBy: u.username },
    });

    // Khoá tồn theo thứ tự cố định để hai phiếu đồng thời không khoá chéo nhau
    const pairs = itemIds.flatMap((i) => [[wh.id, i] as const, ...(toWh ? [[toWh.id, i] as const] : [])]);
    const bal = await this.lockBalances(tx, pairs);
    const name = (id: string) => `${items.get(id)!.code} ${items.get(id)!.name}`;
    const move = (w: string, itemId: string, qty: Dec, value: bigint) => this.applyMove(tx, bal, doc.id, docDate, w, itemId, qty, value, name(itemId));

    const lines: Line[] = [];
    const gl: PostLine[] = [];
    const dept = dto.usaliDept ?? wh.usaliDept ?? null;
    const sum = (m: Map<string, bigint>, k: string, v: bigint) => m.set(k, (m.get(k) ?? 0n) + v);
    let voucher: VoucherType = 'TH';
    let net = 0n;
    let vat = 0n;
    let invoice: { serial: string; invoiceNo: string; invoiceDate: IsoDate; supplierId: string } | null = null;

    if (dto.type === 'RECEIPT') {
      const method = dto.payMethod ?? (dto.supplierId ? 'SUPPLIER' : undefined);
      if (!method) throw new BadRequestException('Chọn nhà cung cấp (ghi công nợ 331) hoặc hình thức trả tiền mặt / chuyển khoản');
      const supplier = dto.supplierId ? await tx.supplier.findUnique({ where: { id: dto.supplierId } }) : null;
      if (dto.supplierId && !supplier?.isActive) throw new BadRequestException('Nhà cung cấp không có hoặc đã ngừng');
      if (method === 'SUPPLIER' && !supplier) throw new BadRequestException('Ghi công nợ cần chọn nhà cung cấp');
      const byAcc = new Map<string, bigint>();
      let transitFreight = 0n;
      for (const l of dto.lines) {
        if (!l.unitPrice) throw new BadRequestException(`${name(l.itemId)}: cần đơn giá nhập`);
        const qty = new D(l.qty);
        const unit = BigInt(l.unitPrice);
        const amount = BigInt(qty.mul(unit.toString()).toFixed(0, D.ROUND_HALF_UP));
        const it = items.get(l.itemId)!;
        if (it.perishable && !l.expiryDate) throw new BadRequestException(`${name(l.itemId)}: hàng có hạn dùng, nhập hạn dùng của lô`);
        if (l.expiryDate && l.expiryDate.slice(0, 10) < docDate) throw new BadRequestException(`${name(l.itemId)}: lô đã hết hạn (${fmtDate(l.expiryDate)}), không nhập kho`);
        const freight = opts?.transit?.freight.get(l.poLineId ?? l.itemId) ?? 0n;
        await move(wh.id, l.itemId, qty, amount + freight);
        if (it.perishable || l.expiryDate) await lotReceive(tx, { docId: doc.id, warehouseId: wh.id, itemId: l.itemId, qty, lotNo: l.lotNo?.trim() || null, expiryDate: (l.expiryDate?.slice(0, 10) as IsoDate) ?? null });
        lines.push({ itemId: l.itemId, qty, unitCost: unit, amount, freightValue: freight, poLineId: l.poLineId, lotNo: l.lotNo?.trim() || null, expiryDate: l.expiryDate?.slice(0, 10) ?? null });
        sum(byAcc, items.get(l.itemId)!.inventoryAccount, amount + freight);
        net += amount;
        transitFreight += freight;
      }
      const transitGoods = opts?.transit?.goods ?? 0n;
      if (transitGoods < 0n || transitGoods > net) throw new BadRequestException('Giá trị hàng đi đường vượt tiền hàng của phiếu');
      const rate = dto.vatRateBp ?? null;
      const calc = rate === null ? 0n : (net * BigInt(rate) + 5000n) / 10000n;
      vat = dto.vat !== undefined ? BigInt(dto.vat) : calc;
      if (rate === null && vat !== 0n) throw new BadRequestException('Không có thuế suất thì tiền thuế bằng 0');
      if (vat - calc > 1000n || calc - vat > 1000n) throw new BadRequestException(`Tiền thuế ${vat} lệch quá xa ${calc} (tiền hàng × thuế suất)`);
      if (dto.invoiceNo) {
        if (!supplier || !dto.invoiceSerial || !dto.invoiceDate) throw new BadRequestException('Hoá đơn cần nhà cung cấp, ký hiệu, số và ngày hoá đơn');
        const serial = dto.invoiceSerial.trim().toUpperCase();
        if (dto.invoiceDate > docDate) throw new BadRequestException('Ngày hoá đơn không sau ngày nhập kho');
        const dup = await tx.purchaseInvoice.findUnique({ where: { supplierId_serial_invoiceNo: { supplierId: supplier.id, serial, invoiceNo: dto.invoiceNo } } });
        if (dup) throw new ConflictException(`Hoá đơn ${serial} số ${dto.invoiceNo} của ${supplier.name} đã nhập`);
        invoice = { serial, invoiceNo: dto.invoiceNo, invoiceDate: dto.invoiceDate as IsoDate, supplierId: supplier.id };
      } else if (vat > 0n) throw new BadRequestException('Có thuế GTGT đầu vào thì phải nhập số hoá đơn');
      const desc = `${docNo} ${dto.description}`;
      for (const [acc, v] of byAcc) gl.push({ account: acc, debit: v, description: desc, usaliDept: dept });
      gl.push({ account: '1331', debit: vat, description: `Thuế GTGT đầu vào ${desc}` });
      const c = CREDIT[method];
      if (transitGoods + transitFreight > 0n) gl.push({ account: '151', credit: transitGoods + transitFreight, description: `Hàng đi đường về kho ${desc}` });
      gl.push({ account: c.account, credit: net - transitGoods + vat, description: desc, ...(method === 'SUPPLIER' ? { partnerType: 'SUPPLIER', partnerId: supplier!.id } : {}) });
      voucher = c.voucher;
      await tx.stockDoc.update({
        where: { id: doc.id },
        data: { supplierId: supplier?.id ?? null, payMethod: method, invoiceSerial: invoice?.serial ?? null, invoiceNo: invoice?.invoiceNo ?? null, invoiceDate: invoice ? toDbDate(invoice.invoiceDate) : null, vatRateBp: rate, net, vat },
      });
    } else if (dto.type === 'ISSUE') {
      if (dto.expenseAccount) await this.assertExpense(dto.expenseAccount);
      const dr = new Map<string, bigint>();
      const cr = new Map<string, bigint>();
      for (const l of dto.lines) {
        const it = items.get(l.itemId)!;
        const qty = new D(l.qty);
        const b = bal.get(`${wh.id}:${l.itemId}`)!;
        if (b.qty.lt(qty)) throw new ConflictException(`${name(l.itemId)}: tồn ${b.qty.toString()} ${it.unit}, không đủ xuất ${qty.toString()}`);
        const amount = avgValue(b.qty, b.value, qty);
        if (it.perishable) await lotConsume(tx, { docId: doc.id, warehouseId: wh.id, itemId: l.itemId, qty, balanceBefore: b.qty, today: bd, mode: 'USE', label: name(l.itemId) });
        await move(wh.id, l.itemId, qty.neg(), -amount);
        lines.push({ itemId: l.itemId, qty, unitCost: qty.isZero() ? 0n : BigInt(new D(amount.toString()).div(qty).toFixed(0)), amount });
        sum(dr, dto.expenseAccount ?? it.expenseAccount, amount);
        sum(cr, it.inventoryAccount, amount);
        net += amount;
      }
      const desc = `${docNo} ${dto.description}`;
      for (const [acc, v] of dr) gl.push({ account: acc, debit: v, description: desc, usaliDept: dept });
      for (const [acc, v] of cr) gl.push({ account: acc, credit: v, description: desc });
      await tx.stockDoc.update({ where: { id: doc.id }, data: { net, expenseAccount: dto.expenseAccount ?? null } });
    } else if (dto.type === 'TRANSFER') {
      const byAcc = new Map<string, bigint>();
      for (const l of dto.lines) {
        const it = items.get(l.itemId)!;
        const qty = new D(l.qty);
        const b = bal.get(`${wh.id}:${l.itemId}`)!;
        if (b.qty.lt(qty)) throw new ConflictException(`${name(l.itemId)}: tồn ${b.qty.toString()} ${it.unit}, không đủ chuyển ${qty.toString()}`);
        const amount = avgValue(b.qty, b.value, qty);
        const taken = it.perishable ? await lotConsume(tx, { docId: doc.id, warehouseId: wh.id, itemId: l.itemId, qty, balanceBefore: b.qty, today: bd, mode: 'USE', label: name(l.itemId) }) : [];
        await move(wh.id, l.itemId, qty.neg(), -amount);
        await move(toWh!.id, l.itemId, qty, amount);
        // Lô sang kho nhận giữ nguyên số lô, hạn dùng; phần chưa theo lô vẫn chưa theo lô
        for (const t of taken) await lotReceive(tx, { docId: doc.id, warehouseId: toWh!.id, itemId: l.itemId, qty: t.qty, lotNo: t.lotNo, expiryDate: t.expiryDate });
        lines.push({ itemId: l.itemId, qty, unitCost: BigInt(new D(amount.toString()).div(qty).toFixed(0)), amount });
        sum(byAcc, it.inventoryAccount, amount);
        net += amount;
      }
      // Cùng cơ sở: chỉ đổi chỗ, không phát sinh sổ cái. Khác cơ sở: chuyển giá trị tồn giữa hai cơ sở (cùng pháp nhân)
      if (toWh!.propertyId !== wh.propertyId) {
        const desc = `${docNo} ${dto.description}`;
        for (const [acc, v] of byAcc) gl.push({ account: acc, debit: v, description: desc, propertyId: toWh!.propertyId }, { account: acc, credit: v, description: desc, propertyId: wh.propertyId });
      }
      await tx.stockDoc.update({ where: { id: doc.id }, data: { net } });
    } else {
      // Kiểm kê: số đếm thực tế so với sổ; chênh lệch ghi theo giá bình quân hiện tại
      let short = 0n;
      let over = 0n;
      const invShort = new Map<string, bigint>();
      const invOver = new Map<string, bigint>();
      for (const l of dto.lines) {
        const it = items.get(l.itemId)!;
        const counted = new D(l.qty);
        const b = bal.get(`${wh.id}:${l.itemId}`)!;
        const diff = counted.sub(b.qty);
        let amount = 0n;
        if (diff.lt(0)) {
          amount = avgValue(b.qty, b.value, diff.neg());
          // Thiếu khi kiểm kê: trừ hàng hết hạn trước (huỷ), rồi theo hạn sớm nhất
          if (it.perishable) await lotConsume(tx, { docId: doc.id, warehouseId: wh.id, itemId: l.itemId, qty: diff.neg(), balanceBefore: b.qty, today: bd, mode: 'WRITE_OFF', label: name(l.itemId) });
          await move(wh.id, l.itemId, diff, -amount);
          short += amount;
          sum(invShort, it.inventoryAccount, amount);
        } else if (diff.gt(0)) {
          const unit = b.qty.gt(0) ? new D(b.value.toString()).div(b.qty) : l.unitPrice ? new D(l.unitPrice) : null;
          if (!unit) throw new BadRequestException(`${name(l.itemId)}: sổ đang hết hàng, cần đơn giá cho phần thừa`);
          amount = BigInt(unit.mul(diff).toFixed(0, D.ROUND_HALF_UP));
          await move(wh.id, l.itemId, diff, amount);
          over += amount;
          sum(invOver, it.inventoryAccount, amount);
        }
        lines.push({ itemId: l.itemId, qty: diff, unitCost: diff.isZero() ? 0n : BigInt(new D(amount.toString()).div(diff.abs()).toFixed(0)), amount: diff.lt(0) ? -amount : amount, systemQty: b.qty, countedQty: counted });
      }
      const desc = `${docNo} ${dto.description}`;
      if (short > 0n) {
        gl.push({ account: SHORTAGE, debit: short, description: `Thiếu khi kiểm kê ${desc}`, usaliDept: dept });
        for (const [acc, v] of invShort) gl.push({ account: acc, credit: v, description: desc });
      }
      if (over > 0n) {
        for (const [acc, v] of invOver) gl.push({ account: acc, debit: v, description: desc });
        gl.push({ account: SURPLUS, credit: over, description: `Thừa khi kiểm kê ${desc}`, usaliDept: dept });
      }
      net = over - short;
      await tx.stockDoc.update({ where: { id: doc.id }, data: { net } });
    }

    await tx.stockDocLine.createMany({ data: lines.map((l, i) => ({ docId: doc.id, lineNo: i + 1, itemId: l.itemId, qty: l.qty, unitCost: l.unitCost, amount: l.amount, freightValue: l.freightValue ?? 0n, systemQty: l.systemQty ?? null, countedQty: l.countedQty ?? null, poLineId: l.poLineId ?? null, lotNo: l.lotNo ?? null, expiryDate: l.expiryDate ? toDbDate(l.expiryDate as IsoDate) : null })) });

    let voucherNo: string | null = null;
    if (gl.some((l) => (l.debit ?? 0n) > 0n || (l.credit ?? 0n) > 0n)) {
      const supplierName = dto.supplierId ? (await tx.supplier.findUnique({ where: { id: dto.supplierId }, select: { name: true } }))?.name : null;
      const e = await this.ledger.postTx(tx, { voucherType: voucher, postingDate: docDate, docDate: invoice?.invoiceDate ?? docDate, propertyId: wh.propertyId, description: `${docNo}: ${dto.description}`, counterparty: supplierName ?? null, source: 'STOCK', sourceRef: `STOCK:${doc.id}`, actor: u.username, lines: gl });
      voucherNo = e.voucherNo;
      await tx.stockDoc.update({ where: { id: doc.id }, data: { glEntryId: e.id } });
      if (invoice) {
        const sup = await tx.supplier.findUniqueOrThrow({ where: { id: invoice.supplierId } });
        const mainAcc = [...gl].filter((l) => INVENTORY_ACCOUNTS.includes(l.account) && l.debit).sort((a, b) => Number((b.debit ?? 0n) - (a.debit ?? 0n)))[0].account;
        // Phase 49: phiếu nhập theo đơn mua: đối chiếu 3 chiều ngay khi ghi hoá đơn
        const match = dto.purchaseOrderId ? await matchReceiptInvoiceTx(tx, doc.id, net) : null;
        const pi = await tx.purchaseInvoice.create({
          data: { supplierId: sup.id, propertyId: wh.propertyId, serial: invoice.serial, invoiceNo: invoice.invoiceNo, invoiceDate: toDbDate(invoice.invoiceDate), postingDate: toDbDate(docDate), dueDate: toDbDate(addDays(invoice.invoiceDate, sup.paymentTermDays)), description: `${docNo} ${dto.description}`, expenseAccount: mainAcc, usaliDept: dept, net, vatRateBp: dto.vatRateBp ?? null, vat, total: net + vat, glEntryId: e.id, stockDocId: doc.id, createdBy: u.username, taxDeductibility: deductibilityOnCreate(net + vat, noncashThreshold()), purchaseOrderId: dto.purchaseOrderId ?? null, ...(match ? { matchStatus: match.status, matchDetail: match as unknown as Prisma.InputJsonValue } : {}) },
        });
        if (match?.status === 'VARIANCE') await this.audit.log(tx, { actor: u.username, propertyId: wh.propertyId, action: 'purchase_invoice.match_variance', entity: 'purchase_invoice', entityId: pi.id, after: { docNo, reasons: match.reasons } });
      }
    }
    await this.audit.log(tx, { actor: u.username, propertyId: wh.propertyId, action: `stock_doc.${dto.type.toLowerCase()}`, entity: 'stock_doc', entityId: doc.id, after: { docNo, net, vat, voucherNo, lines: lines.length } });
    return doc.id;
  }

  /** Huỷ phiếu: phát sinh ngược từng dòng thẻ kho và lập bút toán đảo ở ngày kinh doanh hiện tại. */
  async cancelDoc(id: string, dto: CancelDocDto, u: AuthUser) {
    const d = await this.prisma.stockDoc.findUnique({ where: { id }, include: { moves: { orderBy: { createdAt: 'asc' } }, lines: true } });
    if (!d) throw new NotFoundException('Không có phiếu kho');
    this.assert(u, d.propertyId, [Role.ACCOUNTANT, Role.MANAGER]);
    if (d.status === StockDocStatus.CANCELLED) throw new ConflictException('Phiếu đã huỷ');
    // Phase 175: phiếu nhận từ lô hàng ghép đã chuyển giá trị khỏi TK 151 và chốt số đủ / thiếu / hỏng: không huỷ
    if (await this.prisma.freightShipmentLine.findFirst({ where: { stockDocId: id }, select: { id: true } })) {
      throw new ConflictException({ statusCode: 409, code: 'FREIGHT_RECEIPT_LOCKED', message: 'Phiếu nhận từ lô hàng ghép ra đảo không huỷ được: hàng sai thì ghi phiếu xuất điều chỉnh hoặc phiếu đòi tiền' });
    }
    const out = await this.prisma.$transaction(async (tx) => {
      const n = await tx.stockDoc.updateMany({ where: { id, status: StockDocStatus.POSTED }, data: { status: StockDocStatus.CANCELLED, cancelReason: dto.reason } });
      if (n.count !== 1) throw new ConflictException('Phiếu đã huỷ');
      const p = await tx.property.findUniqueOrThrow({ where: { id: d.propertyId }, select: { businessDate: true } });
      const date = fromDbDate(p.businessDate);
      const items = new Map((await tx.stockItem.findMany({ where: { id: { in: d.lines.map((l) => l.itemId) } } })).map((i) => [i.id, `${i.code} ${i.name}`]));
      const bal = await this.lockBalances(tx, d.moves.map((m) => [m.warehouseId, m.itemId] as const));
      for (const m of d.moves) await this.applyMove(tx, bal, d.id, date, m.warehouseId, m.itemId, m.qty.neg(), -m.value, items.get(m.itemId) ?? m.itemId);
      await lotReverse(tx, d.id, async (lotId) => {
        const l = await tx.stockLot.findUnique({ where: { id: lotId }, select: { itemId: true } });
        return items.get(l?.itemId ?? '') ?? 'Mặt hàng';
      });
      const vatReversals: string[] = [];
      let paidVouchers: string[] = [];
      if (d.glEntryId) {
        // khoá hoá đơn của phiếu trước khi lấy số chứng từ đảo: cùng thứ tự khoá với đường trả nhà cung cấp, và đọc trạng thái thuế sau
        // khi một lần trả đang ghi dở đã xong
        const invoices = await tx.$queryRaw<{ id: string; serial: string; invoice_no: string; total: bigint; tax: string; paid_entry_id: string | null }[]>`
          SELECT id, serial, invoice_no, total, tax_deductibility::text AS tax, paid_entry_id FROM purchase_invoices WHERE stock_doc_id = ${id}::uuid AND status = 'POSTED' ORDER BY id FOR UPDATE`;
        const r = await this.ledger.reverseTx(tx, d.glEntryId, date, `huỷ phiếu kho ${d.docNo}: ${dto.reason}`, u.username);
        await tx.stockDoc.update({ where: { id }, data: { cancelEntryId: r.id } });
        await tx.purchaseInvoice.updateMany({ where: { stockDocId: id, status: PurchaseInvoiceStatus.POSTED }, data: { status: PurchaseInvoiceStatus.CANCELLED, cancelEntryId: r.id, cancelReason: `Huỷ phiếu nhập ${d.docNo}: ${dto.reason}` } });
        // Hoá đơn từ ngưỡng đã trả tiền mặt có bút toán loại thuế khỏi khấu trừ: đảo theo, như khi huỷ hoá đơn nhập tay ở Kế toán.
        // Dấu đã trả giữ nguyên; tiền đã trả thành tiền chưa gắn hoá đơn của nhà cung cấp.
        for (const i of invoices.filter((x) => x.tax === 'NON_DEDUCTIBLE_TAX_ADJUSTMENT')) {
          const v = await reverseNonCashVatTx(tx, this.ledger, i.id, date, `huỷ phiếu nhập ${d.docNo}, hoá đơn ${i.serial}/${i.invoice_no}`, u.username);
          if (v) vatReversals.push(v);
          await tx.purchaseInvoice.update({ where: { id: i.id }, data: { taxDeductibility: deductibilityOnCreate(i.total, noncashThreshold()) } });
        }
        const paidIds = invoices.flatMap((i) => (i.paid_entry_id ? [i.paid_entry_id] : []));
        if (paidIds.length) paidVouchers = (await tx.glEntry.findMany({ where: { id: { in: paidIds }, reversedBy: { is: null } }, select: { voucherNo: true } })).map((e) => e.voucherNo);
      }
      // Nhận hàng theo PO: trả lại số lượng chưa nhận
      if (d.purchaseOrderId) {
        for (const l of d.lines) if (l.poLineId) await tx.purchaseOrderLine.update({ where: { id: l.poLineId }, data: { receivedQty: { decrement: l.qty } } });
        await this.refreshOrderStatus(tx, d.purchaseOrderId);
      }
      await this.audit.log(tx, { actor: u.username, propertyId: d.propertyId, action: 'stock_doc.cancel', entity: 'stock_doc', entityId: id, after: { docNo: d.docNo, reason: dto.reason, vatAdjustmentReversals: vatReversals.length ? vatReversals : undefined }, sensitive: true });
      return { vatReversals, paidVouchers };
    });
    // vatAdjustmentReversals: chứng từ đảo bút toán loại thuế của hoá đơn đã trả tiền mặt. paidVoucherNos: chứng từ chi đã trả hoá đơn của
    // phiếu, còn hiệu lực: tiền đó nay là tiền đã trả chưa gắn hoá đơn. Màn hình dùng hai giá trị này để nói rõ việc vừa làm.
    return { ...(await this.doc(u, id)), vatAdjustmentReversals: out.vatReversals, paidVoucherNos: out.paidVouchers };
  }

  async refreshOrderStatus(tx: Tx, orderId: string) {
    const o = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
    if (o.status === 'CANCELLED') return;
    const any = o.lines.some((l) => l.receivedQty.gt(0));
    const all = o.lines.every((l) => l.receivedQty.gte(l.qty));
    await tx.purchaseOrder.update({ where: { id: orderId }, data: { status: all ? 'RECEIVED' : any ? 'PARTIAL' : 'OPEN' } });
  }

  // ------------------------------------------------------------ nội bộ

  private async lockBalances(tx: Tx, pairs: readonly (readonly [string, string])[]) {
    const keys = [...new Set(pairs.map(([w, i]) => `${w}:${i}`))].sort();
    const out = new Map<string, { qty: Dec; value: bigint }>();
    for (const k of keys) {
      const [w, i] = k.split(':');
      await tx.$executeRaw`INSERT INTO stock_balances (warehouse_id, item_id, qty, value, updated_at) VALUES (${w}::uuid, ${i}::uuid, 0, 0, now()) ON CONFLICT DO NOTHING`;
      const [r] = await tx.$queryRaw<{ qty: string; value: bigint }[]>`SELECT qty::text AS qty, value FROM stock_balances WHERE warehouse_id = ${w}::uuid AND item_id = ${i}::uuid FOR UPDATE`;
      out.set(k, { qty: new D(r.qty), value: BigInt(r.value) });
    }
    return out;
  }

  private async applyMove(tx: Tx, bal: Map<string, { qty: Dec; value: bigint }>, docId: string, date: IsoDate, warehouseId: string, itemId: string, qty: Dec, value: bigint, label: string) {
    const k = `${warehouseId}:${itemId}`;
    const b = bal.get(k)!;
    const nq = b.qty.add(qty);
    let nv = b.value + value;
    if (nq.lt(0)) throw new ConflictException(`${label}: tồn kho không đủ (còn ${b.qty.toString()})`);
    // Hết số lượng mà còn lệch vài đồng do làm tròn: dồn vào lần xuất này
    if (nq.isZero() && nv !== 0n) {
      if (nv < 0n && nv > -1000n) nv = 0n;
      else if (nv > 0n && nv < 1000n) nv = 0n;
    }
    if (nv < 0n) throw new ConflictException(`${label}: giá trị tồn sẽ âm, không thể ghi phiếu này (có thể hàng đã xuất theo giá khác)`);
    await tx.stockBalance.update({ where: { warehouseId_itemId: { warehouseId, itemId } }, data: { qty: nq, value: nv } });
    await tx.stockMove.create({ data: { warehouseId, itemId, docId, moveDate: toDbDate(date), qty, value: nv - b.value, balanceQty: nq, balanceValue: nv } });
    bal.set(k, { qty: nq, value: nv });
  }

  /** Số phiếu liên tục theo loại và tháng, vd NK2612-0001 */
  async nextNo(tx: Tx, prefix: string, date: IsoDate) {
    const ym = date.slice(2, 4) + date.slice(5, 7);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'stock:' + prefix + ':' + ym}))`;
    const like = `${prefix}${ym}-`;
    const n =
      prefix === 'YC'
        ? await tx.purchaseRequest.count({ where: { requestNo: { startsWith: like } } })
        : prefix === 'DH'
          ? await tx.purchaseOrder.count({ where: { orderNo: { startsWith: like } } })
          : await tx.stockDoc.count({ where: { docNo: { startsWith: like } } });
    return `${like}${String(n + 1).padStart(4, '0')}`;
  }
}
