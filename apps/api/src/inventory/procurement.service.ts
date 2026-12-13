import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PurchaseRequestStatus, Role, SoleSourceStatus } from '@lc/db';
import { BUDGET_DEPTS, BUDGET_DEPT_LABEL, budgetAvailable, budgetPeriod, budgetUsedPct, fromDbDate, parseVendorWeights, toDbDate, vendorScore, type BudgetDept } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { budgetCheckTx, budgetPositionsTx, budgetSnapshot } from './budget';
import type { BudgetEnvelopeDto, QuoteDto, SoleSourceDecideDto, SoleSourceDto } from './dto';
import { rfqConfig } from './rfq';

const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
export const vendorConfig = () => ({
  threshold: num(process.env.VENDOR_SCORE_MIN, 70),
  windowDays: Math.max(1, Math.trunc(num(process.env.VENDOR_SCORE_WINDOW_DAYS, 180))),
  minReceipts: Math.max(1, Math.trunc(num(process.env.VENDOR_SCORE_MIN_RECEIPTS, 3))),
  weights: parseVendorWeights(process.env.VENDOR_SCORE_WEIGHTS),
});

const money = (v: bigint) => v.toString();

/**
 * Phase 113: ngân sách mua hàng theo bộ phận (đặt, xem đã dùng / còn lại, kiểm thử trước khi lập yêu cầu).
 * Phase 115: báo giá theo yêu cầu mua, ngoại lệ một nguồn (quản trị hệ thống duyệt), chấm điểm nhà cung cấp.
 */
@Injectable()
export class ProcurementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private need(u: AuthUser, codes: string[], propertyId: string, what: string) {
    if (!codes.some((c) => hasPerm(u, c, propertyId))) throw new ForbiddenException(`Bạn không có quyền ${what} tại ${propertyId}`);
  }

  private async businessDate(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return fromDbDate(p.businessDate);
  }

  // ------------------------------------------------------------ ngân sách

  /** Bảng ngân sách của cơ sở tại ngày `on`: mỗi bộ phận có ngân sách tháng / quý, đã ghi sổ, cam kết, còn lại */
  async budgetBoard(u: AuthUser, propertyId: string, on?: string) {
    this.need(u, ['FIN.BUDGET', 'PC.APPROVE', 'FIN.BUDGET.OVERRIDE'], propertyId, 'xem ngân sách');
    const date = on ?? (await this.businessDate(propertyId));
    const rows = await this.prisma.$transaction(async (tx) => {
      const out = [];
      for (const department of BUDGET_DEPTS) {
        const positions = await budgetPositionsTx(tx, propertyId, department, date);
        const view = (kind: 'MONTH' | 'QUARTER') => {
          const p = positions.find((x) => x.periodKind === kind);
          if (!p) return null;
          return {
            envelopeId: p.envelopeId, periodStart: p.periodStart, periodEnd: p.periodEnd, amount: money(p.amount), actual: money(p.actual), committed: money(p.committed), available: money(budgetAvailable(p)), usedPct: budgetUsedPct(p),
            detail: { receipts: money(p.detail.receipts), invoices: money(p.detail.invoices), openOrders: money(p.detail.openOrders), approvedRequests: money(p.detail.approvedRequests) },
          };
        };
        out.push({ department, label: BUDGET_DEPT_LABEL[department], month: view('MONTH'), quarter: view('QUARTER') });
      }
      return out;
    });
    const held = await this.prisma.purchaseRequest.count({ where: { propertyId, status: PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED } });
    return { propertyId, on: date, month: budgetPeriod(date, 'MONTH'), quarter: budgetPeriod(date, 'QUARTER'), heldRequests: held, rows };
  }

  async envelopes(u: AuthUser, propertyId: string, year: number) {
    this.need(u, ['FIN.BUDGET', 'PC.APPROVE', 'FIN.BUDGET.OVERRIDE'], propertyId, 'xem ngân sách');
    const rows = await this.prisma.budgetEnvelope.findMany({ where: { propertyId, periodStart: { gte: toDbDate(`${year}-01-01`), lt: toDbDate(`${year + 1}-01-01`) } }, orderBy: [{ periodStart: 'asc' }, { department: 'asc' }] });
    return rows.map((r) => ({ ...r, periodStart: fromDbDate(r.periodStart), amount: money(r.amount) }));
  }

  /** Đặt / sửa ngân sách một kỳ (ngày đầu tháng / quý); sửa ghi nhật ký trước / sau */
  async setEnvelope(dto: BudgetEnvelopeDto, u: AuthUser) {
    this.need(u, ['FIN.BUDGET'], dto.propertyId, 'đặt ngân sách');
    const start = budgetPeriod(dto.periodStart, dto.periodKind).start;
    if (start !== dto.periodStart) throw new BadRequestException(`Ngày bắt đầu kỳ phải là ngày đầu ${dto.periodKind === 'MONTH' ? 'tháng' : 'quý'} (${start})`);
    const department = dto.department as BudgetDept;
    const key = { propertyId_department_periodKind_periodStart: { propertyId: dto.propertyId, department, periodKind: dto.periodKind, periodStart: toDbDate(start) } };
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.budgetEnvelope.findUnique({ where: key });
      const row = before
        ? await tx.budgetEnvelope.update({ where: { id: before.id }, data: { amount: BigInt(dto.amount), note: dto.note?.trim() || before.note, updatedBy: u.username } })
        : await tx.budgetEnvelope.create({ data: { propertyId: dto.propertyId, department, periodKind: dto.periodKind, periodStart: toDbDate(start), amount: BigInt(dto.amount), note: dto.note?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: before ? 'budget.update' : 'budget.create', entity: 'budget_envelope', entityId: row.id, before: before ? { amount: money(before.amount) } : undefined, after: { department, periodKind: dto.periodKind, periodStart: start, amount: dto.amount } });
      return { ...row, periodStart: start, amount: money(row.amount) };
    });
  }

  /** Xem trước: khoản chi `amount` của bộ phận hôm nay có vượt ngân sách không */
  async budgetPreview(u: AuthUser, propertyId: string, department: string, amount: bigint) {
    this.need(u, ['PC.REQUEST', 'FIN.BUDGET'], propertyId, 'xem ngân sách');
    if (!(BUDGET_DEPTS as readonly string[]).includes(department)) throw new BadRequestException('Bộ phận không hợp lệ');
    const date = await this.businessDate(propertyId);
    const v = await this.prisma.$transaction((tx) => budgetCheckTx(tx, propertyId, department, date, amount));
    return budgetSnapshot(v, date);
  }

  // ------------------------------------------------------------ báo giá

  async addQuote(requestId: string, dto: QuoteDto, u: AuthUser) {
    const r = await this.prisma.purchaseRequest.findUnique({ where: { id: requestId } });
    if (!r) throw new NotFoundException('Không có yêu cầu mua');
    this.need(u, ['PC.QUOTE'], r.propertyId, 'ghi báo giá');
    const open: PurchaseRequestStatus[] = [PurchaseRequestStatus.SUBMITTED, PurchaseRequestStatus.APPROVED, PurchaseRequestStatus.BUDGET_OVERRIDE_REQUIRED];
    if (!open.includes(r.status)) throw new ConflictException('Chỉ ghi báo giá cho yêu cầu chưa lên đơn');
    const sup = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId } });
    if (!sup?.isActive) throw new BadRequestException('Nhà cung cấp không có hoặc đã ngừng');
    if (BigInt(dto.total) <= 0n) throw new BadRequestException('Giá báo phải lớn hơn 0');
    const today = await this.businessDate(r.propertyId);
    if (dto.validUntil && dto.validUntil.slice(0, 10) < today) throw new BadRequestException('Báo giá đã hết hiệu lực');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const q = await tx.purchaseQuote.create({ data: { propertyId: r.propertyId, requestId, supplierId: sup.id, total: BigInt(dto.total), validUntil: dto.validUntil ? toDbDate(dto.validUntil.slice(0, 10)) : null, reference: dto.reference?.trim() || null, note: dto.note?.trim() || null, createdBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'purchase_quote.add', entity: 'purchase_request', entityId: requestId, after: { supplier: sup.code, total: dto.total, validUntil: dto.validUntil ?? null, reference: dto.reference ?? null } });
        return { ...q, total: money(q.total) };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Nhà cung cấp này đã có báo giá cho yêu cầu; rút báo giá cũ rồi ghi lại');
      throw e;
    }
  }

  async withdrawQuote(id: string, u: AuthUser) {
    const q = await this.prisma.purchaseQuote.findUnique({ where: { id } });
    if (!q) throw new NotFoundException('Không có báo giá');
    this.need(u, ['PC.QUOTE'], q.propertyId, 'rút báo giá');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.purchaseQuote.updateMany({ where: { id, withdrawnAt: null }, data: { withdrawnAt: new Date(), withdrawnBy: u.username } });
      if (n.count !== 1) throw new ConflictException('Báo giá đã rút');
      await this.audit.log(tx, { actor: u.username, propertyId: q.propertyId, action: 'purchase_quote.withdraw', entity: 'purchase_request', entityId: q.requestId, after: { quoteId: id } });
      return { id, withdrawn: true };
    });
  }

  // ------------------------------------------------------------ ngoại lệ một nguồn

  async soleSources(u: AuthUser, propertyId: string, status?: SoleSourceStatus) {
    this.need(u, ['PC.SOLE_SOURCE', 'PC.SOLE_SOURCE.APPROVE', 'PC.ORDER'], propertyId, 'xem ngoại lệ một nguồn');
    const rows = await this.prisma.soleSourceException.findMany({ where: { propertyId, status }, include: { supplier: { select: { code: true, name: true } }, orders: { select: { id: true, orderNo: true, status: true } } }, orderBy: { requestedAt: 'desc' }, take: 200 });
    return rows.map((r) => ({ ...r, maxAmount: money(r.maxAmount) }));
  }

  async requestSoleSource(dto: SoleSourceDto, u: AuthUser) {
    this.need(u, ['PC.SOLE_SOURCE'], dto.propertyId, 'đề nghị mua một nguồn');
    const sup = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId } });
    if (!sup?.isActive) throw new BadRequestException('Nhà cung cấp không có hoặc đã ngừng');
    if (dto.requestId) {
      const r = await this.prisma.purchaseRequest.findUnique({ where: { id: dto.requestId } });
      if (!r || r.propertyId !== dto.propertyId) throw new BadRequestException('Yêu cầu mua không thuộc cơ sở này');
    }
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.soleSourceException.create({ data: { propertyId: dto.propertyId, supplierId: sup.id, requestId: dto.requestId ?? null, maxAmount: BigInt(dto.maxAmount), reason: dto.reason.trim(), requestedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'sole_source.request', entity: 'sole_source_exception', entityId: x.id, after: { supplier: sup.code, maxAmount: dto.maxAmount, reason: dto.reason.trim(), requestId: dto.requestId ?? null } });
      return { ...x, maxAmount: money(x.maxAmount) };
    });
  }

  /** Chỉ quản trị hệ thống (PC.SOLE_SOURCE.APPROVE) duyệt; người đề nghị không tự duyệt */
  async decideSoleSource(id: string, dto: SoleSourceDecideDto, u: AuthUser) {
    const x = await this.prisma.soleSourceException.findUnique({ where: { id } });
    if (!x) throw new NotFoundException('Không có ngoại lệ');
    this.need(u, ['PC.SOLE_SOURCE.APPROVE'], x.propertyId, 'duyệt ngoại lệ một nguồn');
    if (x.requestedBy === u.username) throw new ForbiddenException('Không tự duyệt ngoại lệ do mình đề nghị');
    if (dto.decision === 'REJECT' && !dto.note?.trim()) throw new BadRequestException('Từ chối cần ghi lý do');
    const status = dto.decision === 'APPROVE' ? SoleSourceStatus.APPROVED : SoleSourceStatus.REJECTED;
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.soleSourceException.updateMany({ where: { id, status: SoleSourceStatus.PENDING }, data: { status, decidedBy: u.username, decidedAt: new Date(), decisionNote: dto.note?.trim() || null } });
      if (n.count !== 1) throw new ConflictException('Ngoại lệ đã được quyết');
      await this.audit.log(tx, { actor: u.username, propertyId: x.propertyId, action: `sole_source.${dto.decision.toLowerCase()}`, entity: 'sole_source_exception', entityId: id, after: { note: dto.note ?? null, maxAmount: money(x.maxAmount) }, sensitive: true });
      const out = await tx.soleSourceException.findUniqueOrThrow({ where: { id } });
      return { ...out, maxAmount: money(out.maxAmount) };
    });
  }

  // ------------------------------------------------------------ chấm điểm nhà cung cấp

  /** Điểm 0-100 trong cửa sổ (mặc định 180 ngày): đúng hẹn, không trả hàng lỗi, hoá đơn khớp đơn mua; dưới 70 là kém */
  async scorecard(u: AuthUser, propertyId?: string, days?: number) {
    if (propertyId) this.need(u, ['AP.VENDOR', 'PC.ORDER'], propertyId, 'xem điểm nhà cung cấp');
    else if (!hasPerm(u, 'AP.VENDOR', null) && !hasPerm(u, 'PC.ORDER', null)) throw new ForbiddenException('Bạn không có quyền xem điểm nhà cung cấp');
    const cfg = vendorConfig();
    const window = Math.min(Math.max(days ?? cfg.windowDays, 1), 730);
    const since = new Date(Date.now() - window * 86_400_000);
    const sinceDate = toDbDate(since.toISOString().slice(0, 10));
    const prop = propertyId ? Prisma.sql`AND property_id = ${propertyId}` : Prisma.empty;
    const checks = await this.prisma.$queryRaw<{ supplier_id: string; deliveries: number; on_time: number; receipts: number; quality_pass: number; rejected: string }[]>`
      SELECT supplier_id::text, count(*) FILTER (WHERE on_time IS NOT NULL)::int AS deliveries, count(*) FILTER (WHERE on_time)::int AS on_time,
             count(*)::int AS receipts, count(*) FILTER (WHERE qty_rejected = 0)::int AS quality_pass, coalesce(sum(qty_rejected), 0)::text AS rejected
      FROM po_receipt_checks WHERE received_on >= ${sinceDate} ${prop} GROUP BY supplier_id`;
    const inv = await this.prisma.$queryRaw<{ supplier_id: string; invoices: number; matched: number }[]>`
      SELECT supplier_id::text, count(*)::int AS invoices, count(*) FILTER (WHERE match_status = 'MATCHED')::int AS matched
      FROM purchase_invoices WHERE purchase_order_id IS NOT NULL AND status = 'POSTED' AND posting_date >= ${sinceDate} ${prop} GROUP BY supplier_id`;
    const ids = [...new Set([...checks.map((c) => c.supplier_id), ...inv.map((i) => i.supplier_id)])];
    const sups = await this.prisma.supplier.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, isActive: true } });
    const rows = sups.map((s) => {
      const c = checks.find((x) => x.supplier_id === s.id);
      const i = inv.find((x) => x.supplier_id === s.id);
      const stats = { deliveries: c?.deliveries ?? 0, onTime: c?.on_time ?? 0, receipts: c?.receipts ?? 0, qualityPass: c?.quality_pass ?? 0, invoices: i?.invoices ?? 0, priceMatched: i?.matched ?? 0 };
      return { supplierId: s.id, code: s.code, name: s.name, isActive: s.isActive, ...stats, rejectedQty: new Prisma.Decimal(c?.rejected ?? '0').toString(), ...vendorScore(stats, { weights: cfg.weights, minReceipts: cfg.minReceipts, threshold: cfg.threshold }) };
    });
    rows.sort((a, b) => (a.score ?? 101) - (b.score ?? 101) || a.code.localeCompare(b.code));
    return { propertyId: propertyId ?? null, days: window, threshold: cfg.threshold, minReceipts: cfg.minReceipts, weights: cfg.weights, rfq: { threshold: rfqConfig().threshold.toString(), minQuotes: rfqConfig().minQuotes, splitWindowDays: rfqConfig().splitWindowDays }, rows };
  }

  /** Dùng cho tài khoản quản trị kiểm tra nhanh: ai được duyệt vượt ngân sách tại cơ sở */
  canOverride(u: AuthUser, propertyId: string) {
    return hasPerm(u, 'FIN.BUDGET.OVERRIDE', propertyId) || u.roles.some((r) => r.role === Role.ADMIN);
  }
}
