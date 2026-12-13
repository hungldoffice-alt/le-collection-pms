import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import {
  addDays, fromDbDate, heatGrid, KEY_ROLE_LABEL, keyRoleCoverage, likelihoodFromCount, RISK_DOMAIN_LABEL, RISK_DOMAINS, RISK_ENTRY_STATUS_LABEL, RISK_ENTRY_STATUSES, RISK_LEVEL_LABEL,
  riskLevel, riskScore, toDbDate, type IsoDate, type KeyRole, type RiskDomain, type RiskEntryStatus,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { keyRoleMatrixTx } from '../hr/key-roles';
import { PrismaService } from '../prisma/prisma.service';
import { StatutoryService } from '../statutory/statutory.service';

const VIEW = [Role.MANAGER, Role.ACCOUNTANT];
const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;

export class RiskEntryDto {
  @IsString() @MinLength(5) @MaxLength(200) title!: string;
  @IsIn(RISK_DOMAINS) domain!: RiskDomain;
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(5) likelihood!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(5) impact!: number;
  @IsString() @MinLength(2) @MaxLength(100) owner!: string;
  @IsString() @MinLength(10) @MaxLength(2000) mitigation!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) reviewDue!: string;
}
export class RiskReviewDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(5) likelihood!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(5) impact!: number;
  @IsIn(RISK_ENTRY_STATUSES) status!: RiskEntryStatus;
  @IsString() @MinLength(5) @MaxLength(2000) note!: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) reviewDue?: string;
  @IsOptional() @IsString() @MinLength(10) @MaxLength(2000) mitigation?: string;
}

export interface Indicator {
  code: string;
  domain: RiskDomain;
  label: string;
  count: number;
  detail: string;
  likelihood: number;
  impact: number;
  score: number;
  level: string;
  source: 'LIVE' | 'MANUAL';
  link?: string;
}
const ind = (code: string, domain: RiskDomain, label: string, count: number, impact: number, detail: string, link?: string, steps?: [number, number, number, number]): Indicator | null => {
  const likelihood = likelihoodFromCount(count, steps);
  if (!likelihood) return null;
  const score = riskScore(likelihood, impact);
  return { code, domain, label, count, detail, likelihood, impact, score, level: riskLevel(score), source: 'LIVE', link };
};
const vnd = (n: bigint) => `${n.toLocaleString('vi-VN')} ₫`;

/**
 * Phase 160: sổ rủi ro doanh nghiệp và bản đồ nhiệt theo cơ sở và pháp nhân.
 * Chỉ báo sống đọc thẳng từ các sổ kiểm soát đã có (cảnh báo an ninh, ngoại lệ sau Night Audit, công nợ quá hạn, giấy phép sắp hết hạn,
 * vượt chuẩn nước thải, phiếu kỹ thuật ưu tiên cao, lỗi khoá cửa, thiếu người dự phòng, lô nước không đạt / thu hồi, giữ giá mua,
 * nghĩa vụ thuế quá hạn, nhắc giữ tiền thuế); mỗi chỉ báo quy ra khả năng (theo số việc đang mở) × mức ảnh hưởng (cố định theo loại).
 * Rủi ro nhập tay có người chịu trách nhiệm, biện pháp, hạn rà soát; lịch sử rà soát chỉ thêm.
 */
@Injectable()
export class RiskRegisterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly statutory: StatutoryService,
  ) {}

  private canSee(u: AuthUser, pid: string) {
    return can(u, VIEW, pid) && hasPerm(u, 'GOV.RISK', pid);
  }
  /** Cấp chuỗi: vai trò gán toàn chuỗi và quyền gán toàn chuỗi (hasPerm với null khớp mọi cơ sở nên kiểm riêng) */
  private chainOk(u: AuthUser, roles: Role[], code: string) {
    if (u.roles.some((r) => r.propertyId === null && r.role === Role.ADMIN)) return true;
    return u.roles.some((r) => r.propertyId === null && roles.includes(r.role)) && (u.perms ?? []).some((e) => e.propertyId === null && e.codes.includes(code));
  }

  private async propertyIndicators(pid: string, today: IsoDate): Promise<Indicator[]> {
    const t = toDbDate(today);
    const d90 = toDbDate(addDays(today, -90));
    const d30 = toDbDate(addDays(today, -30));
    const in30 = toDbDate(addDays(today, 30));
    const since7 = new Date(Date.now() - 7 * 86_400_000);
    const [alerts, alertsHigh, exceptions, arOver, priceHolds, docs, docsExpired, envOpen, woHigh, lockFaults, sla, qcRejected, recalls, econtracts, keyGaps] = await Promise.all([
      this.prisma.securityAlert.count({ where: { propertyId: pid, ackAt: null } }),
      this.prisma.securityAlert.count({ where: { propertyId: pid, ackAt: null, severity: 'HIGH' } }),
      this.prisma.auditException.count({ where: { propertyId: pid, status: 'OPEN' } }),
      this.prisma.arInvoice.aggregate({ where: { propertyId: pid, status: 'OPEN', dueDate: { lt: d90 } }, _count: { _all: true }, _sum: { amount: true } }),
      this.prisma.priceVarianceHold.count({ where: { propertyId: pid, status: 'PENDING' } }),
      this.prisma.complianceDocument.count({ where: { propertyId: pid, isActive: true, renewedById: null, expiryDate: { lte: in30 } } }),
      this.prisma.complianceDocument.count({ where: { propertyId: pid, isActive: true, renewedById: null, expiryDate: { lt: t } } }),
      this.prisma.envExceedance.count({ where: { propertyId: pid, status: 'OPEN' } }),
      this.prisma.workOrder.count({ where: { propertyId: pid, priority: 'HIGH', status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      this.prisma.roomLockFault.count({ where: { propertyId: pid, clearedAt: null } }),
      this.prisma.laundryOrder.count({ where: { plantPropertyId: pid, slaBreachedAt: { gte: since7 } } }),
      this.prisma.productionBatch.count({ where: { propertyId: pid, plant: 'WATER', qcStatus: 'QC_REJECTED', runDate: { gte: d30 } } }),
      this.prisma.batchRecall.count({ where: { status: 'OPEN', OR: [{ propertyId: pid }, { lines: { some: { counterpartyPropertyId: pid } } }] } }),
      this.prisma.eContract.count({ where: { propertyId: pid, state: 'FULLY_SIGNED', effectiveTo: { gte: t, lte: in30 } } }),
      keyRoleMatrixTx(this.prisma, [pid], today).then((m) => m.flatMap((p) => p.roles.filter((r) => r.flag !== 'OK').map((r) => KEY_ROLE_LABEL[r.roleCode as KeyRole]))),
    ]);
    const arCount = arOver._count._all;
    const arAmt = arOver._sum.amount ?? 0n;
    return [
      ind('SEC_ALERTS_OPEN', 'CYBER_PII', 'Cảnh báo an ninh chưa xử lý', alerts, alertsHigh ? 4 : 3, `${alerts} cảnh báo chưa xác nhận (${alertsHigh} mức cao)`, '/admin/security-alerts'),
      ind('AUDIT_EXCEPTIONS_OPEN', 'FINANCIAL_TAX', 'Ngoại lệ sau Night Audit chưa giải trình', exceptions, 3, `${exceptions} ngoại lệ đang mở`, '/reports/exceptions'),
      ind('AR_OVERDUE_90', 'FINANCIAL_TAX', 'Công nợ quá hạn trên 90 ngày', arCount, arAmt >= 100_000_000n ? 4 : 3, `${arCount} hoá đơn, ${vnd(arAmt)}`, '/ar', [2, 5, 10, 20]),
      ind('PRICE_HOLDS_PENDING', 'SUPPLY_PLANT', 'Dòng mua bị giữ vì vượt giá', priceHolds, 2, `${priceHolds} dòng chờ duyệt`, '/inventory/price-guard'),
      ind('COMPLIANCE_EXPIRING', 'LEGAL_STATUTORY', 'Giấy phép, hồ sơ bắt buộc hết hạn / sắp hết hạn 30 ngày', docs, docsExpired ? 5 : 4, `${docs} hồ sơ (${docsExpired} đã hết hạn)`, '/compliance', [2, 3, 4, 6]),
      ind('ENV_EXCEEDANCE_OPEN', 'LEGAL_STATUTORY', 'Vượt chuẩn nước thải chưa khắc phục', envOpen, 4, `${envOpen} lần vượt chuẩn đang mở`, '/maintenance/environment', [2, 3, 4, 6]),
      ind('ECONTRACT_EXPIRING', 'LEGAL_STATUTORY', 'Hợp đồng điện tử sắp hết hạn 30 ngày', econtracts, 3, `${econtracts} hợp đồng`, '/sales/econtracts'),
      ind('WORK_ORDERS_HIGH_OPEN', 'OPERATIONAL_QA', 'Phiếu kỹ thuật ưu tiên cao chưa xong', woHigh, 3, `${woHigh} phiếu`, '/maintenance'),
      ind('LOCK_FAULTS_OPEN', 'OPERATIONAL_QA', 'Lỗi khoá cửa chưa xử lý', lockFaults, 3, `${lockFaults} lỗi pin / mất kết nối`, '/maintenance/locks'),
      ind('KEY_ROLE_GAPS', 'OPERATIONAL_QA', 'Vị trí then chốt thiếu người phụ trách / dự phòng', keyGaps.length, 4, keyGaps.join(', '), '/hr/key-roles', [1, 2, 3, 4]),
      ind('LAUNDRY_SLA_7D', 'OPERATIONAL_QA', 'Đồ giặt của khách trả trễ (7 ngày)', sla, 2, `${sla} phiếu quá hạn trả`, '/laundry'),
      ind('WATER_QC_REJECTED_30D', 'SUPPLY_PLANT', 'Lô nước không đạt kiểm nghiệm (30 ngày)', qcRejected, 4, `${qcRejected} lô`, '/production'),
      ind('RECALLS_OPEN', 'SUPPLY_PLANT', 'Đợt thu hồi lô nước đang mở', recalls, 5, `${recalls} đợt`, '/production/trace', [1, 2, 3, 4]),
    ].filter((x): x is Indicator => !!x);
  }

  private async entityIndicators(entityKey: string, today: IsoDate): Promise<Indicator[]> {
    const [overdue, funding, fundingHigh] = await Promise.all([
      this.prisma.statutoryObligation.count({ where: { entityKey, status: 'OPEN', dueDate: { lt: toDbDate(today) } } }),
      this.prisma.taxFundingAlert.count({ where: { entityKey, ackAt: null } }),
      this.prisma.taxFundingAlert.count({ where: { entityKey, ackAt: null, severity: 'HIGH' } }),
    ]);
    return [
      ind('STATUTORY_OVERDUE', 'FINANCIAL_TAX', 'Nghĩa vụ thuế / báo cáo quá hạn chưa hoàn tất', overdue, 5, `${overdue} nghĩa vụ`, '/accounting/statutory', [1, 2, 3, 5]),
      ind('TAX_FUNDING_ALERTS', 'FINANCIAL_TAX', 'Nhắc giữ tiền nộp thuế chưa xác nhận', funding, fundingHigh ? 5 : 4, `${funding} nhắc (${fundingHigh} thiếu tiền)`, '/accounting/tax-provision', [1, 2, 3, 5]),
    ].filter((x): x is Indicator => !!x);
  }

  private manual(e: { id: string; code: string; title: string; domain: string; likelihood: number; impact: number; owner: string; reviewDue: Date; status: string }): Indicator {
    const score = riskScore(e.likelihood, e.impact);
    return { code: e.code, domain: e.domain as RiskDomain, label: e.title, count: 1, detail: `Phụ trách ${e.owner}, rà soát ${fromDbDate(e.reviewDue)}`, likelihood: e.likelihood, impact: e.impact, score, level: riskLevel(score), source: 'MANUAL' };
  }

  private summarize(items: Indicator[]) {
    const sorted = [...items].sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    const byDomain = RISK_DOMAINS.map((d) => {
      const xs = sorted.filter((x) => x.domain === d);
      const max = xs.reduce((a, x) => Math.max(a, x.score), 0);
      return { domain: d, label: RISK_DOMAIN_LABEL[d], count: xs.length, maxScore: max, level: max ? riskLevel(max) : null };
    });
    const maxScore = sorted[0]?.score ?? 0;
    return { indicators: sorted, grid: heatGrid(sorted), byDomain, maxScore, level: maxScore ? riskLevel(maxScore) : null };
  }

  async view(u: AuthUser) {
    const today = todayVN();
    const props = (await this.prisma.property.findMany({ where: { status: { not: 'CLOSED' } }, select: { id: true, name: true }, orderBy: { name: 'asc' } })).filter((p) => this.canSee(u, p.id));
    if (!props.length) throw new ForbiddenException('Cần quyền xem sổ rủi ro (GOV.RISK)');
    const entries = await this.prisma.riskRegisterEntry.findMany({ where: { status: { not: 'CLOSED' } }, orderBy: [{ reviewDue: 'asc' }] });
    const chainVisible = this.chainOk(u, VIEW, 'GOV.RISK');
    const visibleEntries = entries.filter((e) => (e.propertyId ? props.some((p) => p.id === e.propertyId) : chainVisible));
    const byProp = new Map<string, Indicator[]>();
    for (const p of props) {
      const live = await this.propertyIndicators(p.id, today);
      byProp.set(p.id, [...live, ...visibleEntries.filter((e) => e.propertyId === p.id).map((e) => this.manual(e))]);
    }
    const entities = [];
    for (const e of await this.statutory.entities()) {
      if (!e.propertyIds.length || !e.propertyIds.every((pid) => props.some((p) => p.id === pid))) continue;
      const own = await this.entityIndicators(e.entityKey, today);
      const all = [...own, ...e.propertyIds.flatMap((pid) => (byProp.get(pid) ?? []).map((x) => ({ ...x, label: `${props.find((p) => p.id === pid)?.name}: ${x.label}` })))];
      entities.push({ entityKey: e.entityKey, name: e.name, taxCode: e.taxCode, propertyIds: e.propertyIds, ...this.summarize(all) });
    }
    const chainEntries = visibleEntries.filter((e) => !e.propertyId).map((e) => this.manual(e));
    return {
      today,
      domains: RISK_DOMAINS.map((d) => ({ code: d, label: RISK_DOMAIN_LABEL[d] })),
      levels: RISK_LEVEL_LABEL,
      properties: props.map((p) => ({ propertyId: p.id, name: p.name, ...this.summarize(byProp.get(p.id) ?? []) })),
      entities,
      chain: chainVisible ? this.summarize(chainEntries) : null,
      chainEditable: this.canEdit(u, null),
      entries: visibleEntries.map((e) => ({ ...e, reviewDue: fromDbDate(e.reviewDue), score: riskScore(e.likelihood, e.impact), level: riskLevel(riskScore(e.likelihood, e.impact)), statusLabel: RISK_ENTRY_STATUS_LABEL[e.status as RiskEntryStatus], overdue: fromDbDate(e.reviewDue) < today })),
    };
  }

  private canEdit(u: AuthUser, pid: string | null) {
    if (pid) return can(u, [Role.MANAGER], pid) && hasPerm(u, 'GOV.RISK.EDIT', pid);
    return this.chainOk(u, [Role.MANAGER], 'GOV.RISK.EDIT');
  }

  async create(dto: RiskEntryDto, u: AuthUser) {
    const pid = dto.propertyId || null;
    if (pid && !(await this.prisma.property.findUnique({ where: { id: pid }, select: { id: true } }))) throw new BadRequestException('Không có cơ sở');
    if (!this.canEdit(u, pid)) throw new ForbiddenException(pid ? 'Cần quyền ghi sổ rủi ro (GOV.RISK.EDIT) ở cơ sở này' : 'Rủi ro toàn chuỗi cần quản lý cấp chuỗi có GOV.RISK.EDIT');
    if (dto.reviewDue < todayVN()) throw new BadRequestException('Hạn rà soát không được trước hôm nay');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('risk-register'))`;
      const n = await tx.riskRegisterEntry.count();
      const code = `RR-${String(n + 1).padStart(4, '0')}`;
      const e = await tx.riskRegisterEntry.create({ data: { code, title: dto.title.trim(), domain: dto.domain, propertyId: pid, likelihood: dto.likelihood, impact: dto.impact, owner: dto.owner.trim(), mitigation: dto.mitigation.trim(), reviewDue: toDbDate(dto.reviewDue), createdBy: u.username } });
      await tx.riskRegisterReview.create({ data: { entryId: e.id, likelihood: dto.likelihood, impact: dto.impact, status: 'OPEN', note: 'Ghi rủi ro', reviewedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid ?? undefined, action: 'risk.create', entity: 'risk_register_entry', entityId: e.id, after: { code, domain: dto.domain, likelihood: dto.likelihood, impact: dto.impact, owner: dto.owner } });
      return e;
    });
  }

  async review(id: string, dto: RiskReviewDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.riskRegisterEntry.findUnique({ where: { id } });
      if (!e) throw new NotFoundException('Không có rủi ro');
      if (!this.canEdit(u, e.propertyId)) throw new ForbiddenException('Cần quyền ghi sổ rủi ro (GOV.RISK.EDIT)');
      if (e.status === 'CLOSED') throw new ConflictException({ statusCode: 409, code: 'RISK_LOCKED', message: 'Rủi ro đã đóng' });
      if (dto.reviewDue && dto.reviewDue < todayVN()) throw new BadRequestException('Hạn rà soát không được trước hôm nay');
      const closing = dto.status === 'CLOSED';
      await tx.riskRegisterEntry.update({ where: { id }, data: { likelihood: dto.likelihood, impact: dto.impact, status: dto.status, reviewDue: dto.reviewDue ? toDbDate(dto.reviewDue) : undefined, mitigation: dto.mitigation?.trim() || undefined, closedAt: closing ? new Date() : null, closedBy: closing ? u.username : null } });
      await tx.riskRegisterReview.create({ data: { entryId: id, likelihood: dto.likelihood, impact: dto.impact, status: dto.status, note: dto.note.trim(), reviewedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId ?? undefined, action: closing ? 'risk.close' : 'risk.review', entity: 'risk_register_entry', entityId: id, before: { likelihood: e.likelihood, impact: e.impact, status: e.status }, after: { likelihood: dto.likelihood, impact: dto.impact, status: dto.status, note: dto.note.trim() } });
      return { ok: true };
    });
  }

  async history(id: string, u: AuthUser) {
    const e = await this.prisma.riskRegisterEntry.findUnique({ where: { id }, include: { reviews: { orderBy: { reviewedAt: 'asc' } } } });
    if (!e) throw new NotFoundException('Không có rủi ro');
    if (e.propertyId ? !this.canSee(u, e.propertyId) : !this.chainOk(u, VIEW, 'GOV.RISK')) throw new ForbiddenException('Không có quyền xem rủi ro này');
    return { ...e, reviewDue: fromDbDate(e.reviewDue) };
  }
}

@Controller('governance')
export class RiskRegisterController {
  constructor(private readonly svc: RiskRegisterService) {}

  @Allow(VIEW, 'any')
  @Perm('GOV.RISK')
  @Get('risk')
  view(@CurrentUser() u: AuthUser) {
    return this.svc.view(u);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('GOV.RISK.EDIT')
  @Post('risk-entries')
  create(@Body() dto: RiskEntryDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }

  @Allow(VIEW, 'any')
  @Get('risk-entries/:id')
  history(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.history(id, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('GOV.RISK.EDIT')
  @HttpCode(200)
  @Post('risk-entries/:id/review')
  review(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RiskReviewDto, @CurrentUser() u: AuthUser) {
    return this.svc.review(id, dto, u);
  }
}
