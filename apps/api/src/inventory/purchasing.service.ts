import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PurchaseOrderStatus, PurchaseRequestStatus, Role } from '@lc/db';
import { fromDbDate, toDbDate } from '@lc/shared';
import { AuthUser, can, hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { budgetCheckTx, budgetSnapshot, estimateRequestTx, lockBudgetTx } from './budget';
import type { BudgetOverrideDto, DecideDto, PurchaseOrderDto, PurchaseRequestDto, ReceiveDto } from './dto';
import { InventoryService } from './inventory.service';
import { PriceGuardService } from './price-guard';
import { RebalanceService } from './rebalance';
import { orderTotalOf, rfqCheckTx } from './rfq';
import { specCheckTx } from './brand-spec';

const D = Prisma.Decimal;

/** Bộ phận nào cũng được lập yêu cầu mua */
export const REQUEST_ROLES: Role[] = [Role.FNB, Role.HOUSEKEEPING, Role.SPA, Role.FRONT_OFFICE, Role.SALES, Role.STOREKEEPER, Role.ACCOUNTANT, Role.MANAGER];
/** Lập đơn mua gửi nhà cung cấp */
export const BUY_ROLES: Role[] = [Role.ACCOUNTANT, Role.MANAGER];

/**
 * Mua hàng theo Smile BO: bộ phận lập yêu cầu (PR) → quản lý duyệt → kế toán/mua hàng lập đơn (PO) gửi nhà cung cấp
 * → thủ kho nhận hàng (một hoặc nhiều lần) tạo phiếu nhập kho, ghi công nợ 331 và hoá đơn đầu vào nếu có.
 */
@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inv: InventoryService,
    private readonly audit: AuditService,
    private readonly price: PriceGuardService,
    private readonly rebalance: RebalanceService,
  ) {}

  private assert(u: AuthUser, propertyId: string, roles: Role[], what: string) {
    if (!can(u, roles, propertyId)) throw new ForbiddenException(`Bạn không có quyền ${what} tại ${propertyId}`);
  }
  private visible(u: AuthUser): string[] | null {
    const roles = [...REQUEST_ROLES, Role.VIEWER];
    if (u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || roles.includes(r.role)))) return null;
    return [...new Set(u.roles.filter((r) => r.propertyId && roles.includes(r.role)).map((r) => r.propertyId as string))];
  }
  private where(u: AuthUser, propertyId?: string) {
    const v = this.visible(u);
    if (propertyId) {
      if (v && !v.includes(propertyId)) throw new ForbiddenException(`Bạn không xem được mua hàng tại ${propertyId}`);
      return propertyId;
    }
    return v ? { in: v } : undefined;
  }

  // ------------------------------------------------------------ yêu cầu mua (PR)

  requests(u: AuthUser, propertyId?: string, status?: PurchaseRequestStatus) {
    return this.prisma.purchaseRequest.findMany({
      where: { propertyId: this.where(u, propertyId), status },
      include: { lines: true, orders: { select: { id: true, orderNo: true, status: true } }, quotes: { where: { withdrawnAt: null }, include: { supplier: { select: { code: true, name: true } } }, orderBy: { total: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  async request(u: AuthUser, id: string) {
    const r = await this.prisma.purchaseRequest.findUnique({ where: { id }, include: { lines: true, orders: { select: { id: true, orderNo: true, status: true } }, quotes: { where: { withdrawnAt: null }, include: { supplier: { select: { code: true, name: true } } }, orderBy: { total: 'asc' } } } });
    if (!r) throw new NotFoundException('Không có yêu cầu mua');
    this.where(u, r.propertyId);
    return r;
  }

  async createRequest(dto: PurchaseRequestDto, u: AuthUser) {
    this.assert(u, dto.propertyId, REQUEST_ROLES, 'lập yêu cầu mua');
    const items = await this.prisma.stockItem.findMany({ where: { id: { in: dto.lines.map((l) => l.itemId) }, isActive: true } });
    if (items.length !== new Set(dto.lines.map((l) => l.itemId)).size || items.length !== dto.lines.length) throw new BadRequestException('Mặt hàng không hợp lệ hoặc bị lặp');
    if (dto.lines.some((l) => new D(l.qty).lte(0))) throw new BadRequestException('Số lượng phải lớn hơn 0');
    const p = await this.prisma.property.findUnique({ where: { id: dto.propertyId } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const bd = fromDbDate(p.businessDate);
    // Phase 139: cơ sở cùng cụm còn hàng dư / lô sắp hết hạn thì đề xuất điều chuyển trước; mua ngoài phải ghi lý do
    const transfer = await this.rebalance.checkLines(dto.propertyId, dto.lines.map((l) => ({ itemId: l.itemId, qty: new D(l.qty) })));
    const override = dto.transferOverrideReason?.trim() || null;
    if (transfer.length && !override) {
      throw new ConflictException({ statusCode: 409, code: 'TRANSFER_AVAILABLE', message: `Cơ sở cùng cụm còn hàng chuyển được: ${transfer.map((t) => `${t.code} ${t.transferable} ${t.unit} (${t.from.map((f) => f.propertyName).join(', ')})`).join('; ')}. Đề xuất điều chuyển trước, hoặc ghi lý do mua ngoài`, items: transfer });
    }
    // Phase 147: dự án cải tạo phải cùng cơ sở và còn đang làm
    const capexId = dto.capexProjectId ?? null;
    if (capexId) {
      const cp = await this.prisma.capexProject.findUnique({ where: { id: capexId }, select: { propertyId: true, status: true, code: true } });
      if (!cp || cp.propertyId !== dto.propertyId) throw new BadRequestException('Dự án cải tạo không thuộc cơ sở này');
      if (cp.status === 'COMPLETED' || cp.status === 'CANCELLED') throw new ConflictException({ statusCode: 409, code: 'CAPEX_CLOSED', message: `Dự án ${cp.code} đã ${cp.status === 'COMPLETED' ? 'hoàn thành' : 'huỷ'}: không lập thêm yêu cầu mua` });
    }
    // Phase 147: đối chiếu danh mục quy chuẩn thương hiệu; mua cho dự án cải tạo mà lệch quy chuẩn phải ghi lý do và chờ người có quyền duyệt lệch
    const spec = await specCheckTx(this.prisma, dto.lines.map((l) => l.itemId));
    const off = dto.lines.map((l) => ({ itemId: l.itemId, ...spec.get(l.itemId)! })).filter((x) => x.status === 'OFF_SPEC');
    const offReason = dto.offSpecReason?.trim() || null;
    if (capexId && off.length && !offReason) {
      throw new ConflictException({ statusCode: 409, code: 'OFF_SPEC_ITEMS', message: `Mặt hàng lệch quy chuẩn thương hiệu: ${off.map((o) => `${o.code} ${o.name}${o.brandSpecCode ? ` (quy chuẩn ${o.brandSpecCode} đã ngừng)` : ` (chưa gắn quy chuẩn ${o.specCategory ?? ''})`}`).join('; ')}. Chọn mặt hàng đúng quy chuẩn, hoặc ghi lý do để người có quyền duyệt lệch`, items: off });
    }
    const id = await this.prisma.$transaction(async (tx) => {
      // Phase 113: kiểm ngân sách bộ phận trước khi chi; vượt thì chờ ban giám đốc duyệt vượt
      await lockBudgetTx(tx, dto.propertyId, dto.department);
      const est = await estimateRequestTx(tx, dto.propertyId, dto.lines.map((l) => ({ itemId: l.itemId, qty: new D(l.qty), estPrice: l.estPrice ? BigInt(l.estPrice) : null })));
      const verdict = await budgetCheckTx(tx, dto.propertyId, dto.department, bd, est.total);
      const status = verdict.ok ? PurchaseRequestStatus.SUBMITTED : PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED;
      const requestNo = await this.inv.nextNo(tx, 'YC', bd);
      const r = await tx.purchaseRequest.create({
        data: {
          requestNo, propertyId: dto.propertyId, department: dto.department, neededBy: dto.neededBy ? toDbDate(dto.neededBy) : null, note: dto.note ?? null, requestedBy: u.username, status,
          estTotal: est.total, budgetCheck: { ...budgetSnapshot(verdict, bd), unpricedLines: est.unpriced },
          ...(transfer.length ? { transferCheck: transfer as unknown as Prisma.InputJsonValue, transferOverrideBy: u.username, transferOverrideReason: override } : {}),
          capexProjectId: capexId, offSpecLines: off.length, offSpecReason: off.length ? offReason : null,
          lines: { create: dto.lines.map((l) => ({ itemId: l.itemId, qty: new D(l.qty), estPrice: l.estPrice ? BigInt(l.estPrice) : null, note: l.note ?? null, specStatus: spec.get(l.itemId)?.status ?? 'NOT_GOVERNED', brandSpecId: spec.get(l.itemId)?.brandSpecId ?? null })) },
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'purchase_request.create', entity: 'purchase_request', entityId: r.id, after: { requestNo, lines: dto.lines.length, estTotal: est.total.toString(), budget: verdict.configured ? (verdict.ok ? 'OK' : 'OVER') : 'NONE' } });
      if (!verdict.ok) await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'purchase_request.budget_hold', entity: 'purchase_request', entityId: r.id, after: budgetSnapshot(verdict, bd) });
      if (transfer.length) await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'purchase_request.transfer_override', entity: 'purchase_request', entityId: r.id, after: { reason: override, items: transfer } });
      if (off.length) await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'purchase_request.off_spec', entity: 'purchase_request', entityId: r.id, after: { capexProjectId: capexId, reason: offReason, items: off.map((o) => ({ code: o.code, brandSpecCode: o.brandSpecCode, specCategory: o.specCategory })) } });
      return r.id;
    });
    return this.request(u, id);
  }

  /** Quản lý duyệt hoặc từ chối; người lập không tự duyệt yêu cầu của mình (trừ ADMIN). */
  async decide(id: string, dto: DecideDto, u: AuthUser) {
    const r = await this.request(u, id);
    this.assert(u, r.propertyId, [Role.MANAGER], 'duyệt yêu cầu mua');
    if (r.requestedBy === u.username && !u.roles.some((x) => x.role === Role.ADMIN)) throw new ForbiddenException('Không tự duyệt yêu cầu do mình lập');
    if (dto.decision === 'REJECT' && !dto.note?.trim()) throw new BadRequestException('Từ chối cần ghi lý do');
    if (r.status === PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED) throw new ConflictException({ statusCode: 409, code: 'BUDGET_OVERRIDE_REQUIRED', message: 'Yêu cầu vượt ngân sách bộ phận: chờ ban giám đốc duyệt vượt' });
    const waive = dto.decision === 'APPROVE' && this.offSpecGate(r, u);
    let status: PurchaseRequestStatus = dto.decision === 'APPROVE' ? PurchaseRequestStatus.APPROVED : PurchaseRequestStatus.REJECTED;
    await this.prisma.$transaction(async (tx) => {
      // Phase 113: kiểm lại lúc duyệt (các yêu cầu khác có thể đã dùng hết ngân sách từ lúc lập)
      let snapshot: object | undefined;
      if (status === PurchaseRequestStatus.APPROVED) {
        await lockBudgetTx(tx, r.propertyId, r.department);
        const bd = fromDbDate((await tx.property.findUniqueOrThrow({ where: { id: r.propertyId }, select: { businessDate: true } })).businessDate);
        const v = await budgetCheckTx(tx, r.propertyId, r.department, bd, r.estTotal, id);
        if (!v.ok) {
          status = PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED;
          snapshot = budgetSnapshot(v, bd);
        }
      }
      const n = await tx.purchaseRequest.updateMany({
        where: { id, status: PurchaseRequestStatus.SUBMITTED },
        data: status === PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED ? { status, budgetCheck: snapshot } : { status, decidedBy: u.username, decidedAt: new Date(), decisionNote: dto.note ?? null, ...(waive && status === PurchaseRequestStatus.APPROVED ? { offSpecWaivedBy: u.username, offSpecWaivedAt: new Date() } : {}) },
      });
      if (n.count !== 1) throw new ConflictException('Yêu cầu không còn ở trạng thái chờ duyệt');
      if (waive && status === PurchaseRequestStatus.APPROVED) await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'purchase_request.off_spec_waive', entity: 'purchase_request', entityId: id, after: { offSpecLines: r.offSpecLines, reason: r.offSpecReason }, sensitive: true });
      if (status === PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED) await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'purchase_request.budget_hold', entity: 'purchase_request', entityId: id, after: snapshot });
      else await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: `purchase_request.${dto.decision.toLowerCase()}`, entity: 'purchase_request', entityId: id, after: { note: dto.note } });
    });
    return this.request(u, id);
  }

  /** Phase 113: ban giám đốc duyệt / từ chối yêu cầu vượt ngân sách; không tự duyệt yêu cầu của mình, phải ghi lý do */
  async budgetOverride(id: string, dto: BudgetOverrideDto, u: AuthUser) {
    const r = await this.request(u, id);
    if (!hasPerm(u, 'FIN.BUDGET.OVERRIDE', r.propertyId)) throw new ForbiddenException('Chỉ ban giám đốc duyệt được yêu cầu vượt ngân sách');
    if (r.requestedBy === u.username && !u.roles.some((x) => x.role === Role.ADMIN)) throw new ForbiddenException('Không tự duyệt vượt ngân sách yêu cầu do mình lập');
    const reason = dto.reason.trim();
    const approve = dto.decision === 'APPROVE';
    const waive = approve && this.offSpecGate(r, u);
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const n = await tx.purchaseRequest.updateMany({
        where: { id, status: PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED },
        data: approve
          ? { status: PurchaseRequestStatus.APPROVED, decidedBy: u.username, decidedAt: now, decisionNote: reason, budgetOverrideBy: u.username, budgetOverrideAt: now, budgetOverrideReason: reason, ...(waive ? { offSpecWaivedBy: u.username, offSpecWaivedAt: now } : {}) }
          : { status: PurchaseRequestStatus.REJECTED, decidedBy: u.username, decidedAt: now, decisionNote: reason },
      });
      if (n.count !== 1) throw new ConflictException('Yêu cầu không còn chờ duyệt vượt ngân sách');
      if (waive) await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'purchase_request.off_spec_waive', entity: 'purchase_request', entityId: id, after: { offSpecLines: r.offSpecLines, reason: r.offSpecReason }, sensitive: true });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: approve ? 'purchase_request.budget_override' : 'purchase_request.budget_reject', entity: 'purchase_request', entityId: id, after: { reason, estTotal: r.estTotal.toString(), budgetCheck: r.budgetCheck }, sensitive: true });
    });
    return this.request(u, id);
  }

  /**
   * Phase 147: yêu cầu mua cho dự án cải tạo có mặt hàng lệch quy chuẩn chỉ người có PC.SPEC.WAIVE tại cơ sở duyệt được.
   * Trả true khi lần duyệt này là duyệt lệch (ghi người duyệt lệch).
   */
  private offSpecGate(r: { capexProjectId: string | null; offSpecLines: number; propertyId: string }, u: AuthUser): boolean {
    if (!r.capexProjectId || r.offSpecLines <= 0) return false;
    if (!hasPerm(u, 'PC.SPEC.WAIVE', r.propertyId)) throw new ForbiddenException({ statusCode: 403, code: 'OFF_SPEC_WAIVER_REQUIRED', message: `Yêu cầu có ${r.offSpecLines} mặt hàng lệch quy chuẩn thương hiệu cho dự án cải tạo: cần người có quyền duyệt lệch quy chuẩn (PC.SPEC.WAIVE)` });
    return true;
  }

  async cancelRequest(id: string, u: AuthUser) {
    const r = await this.request(u, id);
    if (r.requestedBy !== u.username) this.assert(u, r.propertyId, [Role.MANAGER], 'huỷ yêu cầu mua');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.purchaseRequest.updateMany({ where: { id, status: { in: [PurchaseRequestStatus.SUBMITTED, PurchaseRequestStatus.APPROVED, PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED] } }, data: { status: PurchaseRequestStatus.CANCELLED } });
      if (n.count !== 1) throw new ConflictException('Chỉ huỷ được yêu cầu chờ duyệt hoặc đã duyệt chưa lên đơn');
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'purchase_request.cancel', entity: 'purchase_request', entityId: id });
    });
    return this.request(u, id);
  }

  // ------------------------------------------------------------ đơn mua (PO)

  orders(u: AuthUser, propertyId?: string, status?: PurchaseOrderStatus) {
    return this.prisma.purchaseOrder.findMany({
      where: { propertyId: this.where(u, propertyId), status },
      include: { supplier: { select: { code: true, name: true } }, lines: true, request: { select: { requestNo: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  async order(u: AuthUser, id: string) {
    const o = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: { supplier: { select: { code: true, name: true, taxCode: true } }, lines: true, request: { select: { id: true, requestNo: true } }, receipts: { select: { id: true, docNo: true, docDate: true, net: true, vat: true, status: true } } },
    });
    if (!o) throw new NotFoundException('Không có đơn mua');
    this.where(u, o.propertyId);
    const total = o.lines.reduce((a, l) => a + BigInt(l.qty.mul(l.unitPrice.toString()).toFixed(0, D.ROUND_HALF_UP)), 0n);
    // Phase 135: dòng giữ giá của đơn
    const priceHolds = await this.prisma.priceVarianceHold.findMany({ where: { orderId: id }, orderBy: { requestedAt: 'asc' }, select: { id: true, stage: true, poLineId: true, itemId: true, unitPrice: true, ceiling: true, avgCost: true, varianceBp: true, reasons: true, status: true, decidedBy: true, decisionNote: true } });
    return { ...o, total, priceHolds, receipts: o.receipts.map((r) => ({ ...r, docDate: fromDbDate(r.docDate) })) };
  }

  async createOrder(dto: PurchaseOrderDto, u: AuthUser) {
    const wh = await this.prisma.warehouse.findUnique({ where: { id: dto.warehouseId } });
    if (!wh?.isActive) throw new BadRequestException('Kho nhận không có hoặc đã ngừng');
    this.assert(u, wh.propertyId, BUY_ROLES, 'lập đơn mua');
    const sup = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId } });
    if (!sup?.isActive) throw new BadRequestException('Nhà cung cấp không có hoặc đã ngừng');
    const items = await this.prisma.stockItem.findMany({ where: { id: { in: dto.lines.map((l) => l.itemId) }, isActive: true } });
    if (items.length !== dto.lines.length) throw new BadRequestException('Mặt hàng không hợp lệ hoặc bị lặp');
    if (dto.lines.some((l) => new D(l.qty).lte(0))) throw new BadRequestException('Số lượng phải lớn hơn 0');
    let req: { id: string; department: string; estTotal: bigint } | null = null;
    if (dto.requestId) {
      const r = await this.prisma.purchaseRequest.findUnique({ where: { id: dto.requestId } });
      if (!r || r.propertyId !== wh.propertyId) throw new BadRequestException('Yêu cầu mua không thuộc cơ sở của kho nhận');
      if (r.status !== PurchaseRequestStatus.APPROVED && r.status !== PurchaseRequestStatus.ORDERED) throw new ConflictException('Yêu cầu mua chưa được duyệt');
      req = r;
    }
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: wh.propertyId } });
    const bd = fromDbDate(p.businessDate);
    const total = orderTotalOf(dto.lines);
    const department = req?.department ?? wh.usaliDept;
    const id = await this.prisma.$transaction(async (tx) => {
      // Phase 113: đơn mua cũng không được vượt ngân sách. Đơn từ yêu cầu đã duyệt chỉ kiểm phần vượt giá trị đã duyệt
      // (giá trị yêu cầu đã nằm trong phần cam kết); đơn không có yêu cầu kiểm cả đơn theo bộ phận của kho nhận.
      let budgetOverrideReason: string | null = null;
      const needed = req ? (total > req.estTotal ? total - req.estTotal : 0n) : total;
      if (department && needed > 0n) {
        await lockBudgetTx(tx, wh.propertyId, department);
        const v = await budgetCheckTx(tx, wh.propertyId, department, bd, needed);
        if (!v.ok) {
          const reason = dto.budgetOverrideReason?.trim();
          if (!reason || reason.length < 10 || !hasPerm(u, 'FIN.BUDGET.OVERRIDE', wh.propertyId)) {
            throw new ConflictException({ statusCode: 409, code: 'BUDGET_OVERRIDE_REQUIRED', message: `Đơn vượt ngân sách bộ phận ${department} (còn ${v.tightest?.available.toString() ?? '0'} đồng, cần thêm ${needed.toString()} đồng): cần ban giám đốc duyệt vượt, ghi lý do`, budget: budgetSnapshot(v, bd) });
          }
          budgetOverrideReason = reason;
        }
      }
      // Phase 115: từ ngưỡng phải đủ báo giá hoặc ngoại lệ một nguồn đã duyệt
      const rfq = await rfqCheckTx(tx, { propertyId: wh.propertyId, supplierId: sup.id, requestId: req?.id ?? null, orderTotal: total, today: bd, soleSourceExceptionId: dto.soleSourceExceptionId, justification: dto.rfqJustification });
      const orderNo = await this.inv.nextNo(tx, 'DH', bd);
      const o = await tx.purchaseOrder.create({
        data: {
          orderNo, propertyId: wh.propertyId, supplierId: sup.id, warehouseId: wh.id, requestId: dto.requestId ?? null, expectedDate: dto.expectedDate ? toDbDate(dto.expectedDate) : null, vatRateBp: dto.vatRateBp ?? null, note: dto.note ?? null, createdBy: u.username,
          budgetOverrideReason, rfqQuoteCount: rfq.quoteCount, rfqJustification: rfq.justification, soleSourceExceptionId: rfq.soleSourceExceptionId,
          lines: { create: dto.lines.map((l) => ({ itemId: l.itemId, qty: new D(l.qty), unitPrice: BigInt(l.unitPrice) })) },
        },
      });
      if (dto.requestId) await tx.purchaseRequest.update({ where: { id: dto.requestId }, data: { status: PurchaseRequestStatus.ORDERED } });
      // Phase 135: dòng vượt giá trần / tăng quá ngưỡng so với bình quân 90 ngày → giữ giá chờ duyệt (đơn vẫn lập, chưa nhận hàng được)
      const lines = await tx.purchaseOrderLine.findMany({ where: { orderId: o.id }, select: { id: true, itemId: true, unitPrice: true } });
      await this.price.orderHoldsTx(tx, { id: o.id, propertyId: wh.propertyId, supplierId: sup.id, lines }, bd, u.username);
      await this.audit.log(tx, { actor: u.username, propertyId: wh.propertyId, action: 'purchase_order.create', entity: 'purchase_order', entityId: o.id, after: { orderNo, supplier: sup.code, lines: dto.lines.length, total: total.toString(), rfqQuotes: rfq.quoteCount, soleSource: rfq.soleSourceExceptionId, cheapest: rfq.cheapest } });
      if (budgetOverrideReason) await this.audit.log(tx, { actor: u.username, propertyId: wh.propertyId, action: 'purchase_order.budget_override', entity: 'purchase_order', entityId: o.id, after: { department, total: total.toString(), reason: budgetOverrideReason }, sensitive: true });
      return o.id;
    });
    return this.order(u, id);
  }

  async cancelOrder(id: string, u: AuthUser) {
    const o = await this.order(u, id);
    this.assert(u, o.propertyId, BUY_ROLES, 'huỷ đơn mua');
    if (o.receipts.some((r) => r.status === 'POSTED')) throw new ConflictException('Đơn đã nhận hàng: huỷ các phiếu nhập trước');
    // Phase 173: đơn đang nằm trong lô hàng ghép (đang gom hoặc đang đi đường) không huỷ
    const onShipment = await this.prisma.freightShipmentLine.findFirst({ where: { orderId: id, shipment: { status: { in: ['DRAFT', 'DEPARTED', 'ARRIVED'] } } }, select: { shipment: { select: { code: true, status: true } } } });
    if (onShipment) throw new ConflictException({ statusCode: 409, code: 'FREIGHT_ORDER_ON_SHIPMENT', message: onShipment.shipment.status === 'DRAFT' ? `Đơn đang trong lô hàng ${onShipment.shipment.code}: bỏ khỏi lô trước khi huỷ` : `Đơn đang đi đường trong lô hàng ${onShipment.shipment.code}, không huỷ được` });
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.purchaseOrder.updateMany({ where: { id, status: { in: [PurchaseOrderStatus.OPEN, PurchaseOrderStatus.PARTIAL] } }, data: { status: PurchaseOrderStatus.CANCELLED } });
      if (n.count !== 1) throw new ConflictException('Đơn không còn mở');
      // Phase 115: huỷ đơn thì ngoại lệ một nguồn được dùng lại
      if (o.soleSourceExceptionId) await tx.soleSourceException.updateMany({ where: { id: o.soleSourceExceptionId, status: 'USED' }, data: { status: 'APPROVED' } });
      // Yêu cầu gốc quay lại "đã duyệt" nếu không còn đơn nào khác đang mở
      if (o.requestId) {
        const other = await tx.purchaseOrder.count({ where: { requestId: o.requestId, id: { not: id }, status: { not: PurchaseOrderStatus.CANCELLED } } });
        if (!other) await tx.purchaseRequest.update({ where: { id: o.requestId }, data: { status: PurchaseRequestStatus.APPROVED } });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: o.propertyId, action: 'purchase_order.cancel', entity: 'purchase_order', entityId: id });
    });
    return this.order(u, id);
  }

  /**
   * Nhận hàng theo đơn: tạo phiếu nhập kho (ghi 331 cho nhà cung cấp của đơn), cộng số đã nhận, cập nhật trạng thái đơn.
   * Phase 115: dòng có thể trả lại hàng lỗi (rejectedQty, không nhập kho, đơn vẫn chờ giao bù); mỗi lần nhận ghi kết quả kiểm
   * (đúng hẹn, số nhận, số trả lại) để chấm điểm nhà cung cấp.
   */
  async receive(id: string, dto: ReceiveDto, u: AuthUser) {
    const o = await this.order(u, id);
    if (o.status !== PurchaseOrderStatus.OPEN && o.status !== PurchaseOrderStatus.PARTIAL) throw new ConflictException('Đơn không còn mở để nhận hàng');
    // Phase 174: dòng đang đi đường trong lô hàng ghép nhận ở bước dỡ hàng của lô (giá trị đã nằm ở TK 151)
    const inTransit = await this.prisma.freightShipmentLine.findFirst({ where: { poLineId: { in: dto.lines.map((l) => l.poLineId) }, unloadedAt: null, shipment: { status: { in: ['DEPARTED', 'ARRIVED'] } } }, select: { shipment: { select: { code: true } } } });
    if (inTransit) throw new ConflictException({ statusCode: 409, code: 'FREIGHT_IN_TRANSIT', message: `Hàng của đơn đang đi đường trong lô ${inTransit.shipment.code}: nhận ở trang Hàng ra đảo (dỡ hàng của lô)` });
    const byLine = new Map(o.lines.map((l) => [l.id, l]));
    const accepted = dto.lines.filter((r) => new D(r.qty).gt(0));
    const rejectedQty = dto.lines.reduce((a, r) => a.add(r.rejectedQty ?? '0'), new D(0));
    const rejectNote = dto.lines.filter((r) => r.rejectNote?.trim()).map((r) => r.rejectNote!.trim()).join('; ') || null;
    if (rejectedQty.gt(0) && !rejectNote) throw new BadRequestException('Trả lại hàng lỗi cần ghi lý do');
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: o.propertyId }, select: { businessDate: true } });
    const receivedOn = dto.docDate ?? fromDbDate(p.businessDate);
    // Phase 135: còn dòng giữ giá hoặc giá nhận cao bất thường thì chặn (409 PRICE_VARIANCE_HOLD)
    await this.price.assertReceive({ id: o.id, propertyId: o.propertyId, supplierId: o.supplierId, lines: o.lines.map((l) => ({ id: l.id, itemId: l.itemId, unitPrice: l.unitPrice })) }, accepted.map((r) => ({ poLineId: r.poLineId, unitPrice: r.unitPrice })), fromDbDate(p.businessDate), u.username);
    const docId = await this.prisma.$transaction(
      async (tx) => {
        // Khoá đơn để hai lần nhận đồng thời không vượt số lượng đặt
        await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
        const fresh = new Map((await tx.purchaseOrderLine.findMany({ where: { orderId: id } })).map((l) => [l.id, l]));
        for (const r of dto.lines) {
          const l = fresh.get(r.poLineId);
          if (!l) throw new BadRequestException('Dòng không thuộc đơn này');
          const left = l.qty.sub(l.receivedQty);
          const q = new D(r.qty);
          const rej = new D(r.rejectedQty ?? '0');
          if (q.lt(0) || rej.lt(0) || (q.lte(0) && rej.lte(0))) throw new BadRequestException('Số lượng nhận phải lớn hơn 0 (hoặc ghi số trả lại)');
          if (q.gt(left)) throw new BadRequestException(`Nhận vượt số còn lại của đơn (còn ${left.toString()})`);
        }
        const docId = accepted.length
          ? await this.inv.postDocTx(
              tx,
              {
                type: 'RECEIPT',
                warehouseId: o.warehouseId,
                docDate: dto.docDate,
                description: dto.description?.trim() || `Nhận hàng theo đơn ${o.orderNo} – ${o.supplier.name}`,
                payMethod: 'SUPPLIER',
                supplierId: o.supplierId,
                invoiceSerial: dto.invoiceSerial,
                invoiceNo: dto.invoiceNo,
                invoiceDate: dto.invoiceDate,
                vatRateBp: dto.invoiceNo ? (dto.vatRateBp ?? o.vatRateBp ?? undefined) : undefined,
                vat: dto.invoiceNo ? dto.vat : undefined,
                purchaseOrderId: id,
                lines: accepted.map((r) => ({ itemId: byLine.get(r.poLineId)!.itemId, qty: r.qty, unitPrice: r.unitPrice ?? String(byLine.get(r.poLineId)!.unitPrice), poLineId: r.poLineId, lotNo: r.lotNo, expiryDate: r.expiryDate })),
              },
              u,
            )
          : null;
        for (const r of accepted) await tx.purchaseOrderLine.update({ where: { id: r.poLineId }, data: { receivedQty: { increment: new D(r.qty) } } });
        if (accepted.length) await this.inv.refreshOrderStatus(tx, id);
        const expected = o.expectedDate ? fromDbDate(o.expectedDate) : null;
        const check = await tx.poReceiptCheck.create({
          data: {
            orderId: id, supplierId: o.supplierId, propertyId: o.propertyId, stockDocId: docId, receivedOn: toDbDate(receivedOn), expectedDate: o.expectedDate,
            onTime: expected ? receivedOn <= expected : null, qtyAccepted: accepted.reduce((a, r) => a.add(r.qty), new D(0)), qtyRejected: rejectedQty, rejectNote, createdBy: u.username,
          },
        });
        if (rejectedQty.gt(0)) await this.audit.log(tx, { actor: u.username, propertyId: o.propertyId, action: 'purchase_order.reject_goods', entity: 'purchase_order', entityId: id, after: { checkId: check.id, rejected: rejectedQty.toString(), note: rejectNote } });
        return docId;
      },
      { timeout: 20_000 },
    );
    return { order: await this.order(u, id), doc: docId ? await this.inv.doc(u, docId) : null };
  }
}

