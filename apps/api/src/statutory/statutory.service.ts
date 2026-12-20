import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { FilingPeriod, MediaCategory, PropertyStatus, Role, StatutoryKind, StatutoryStatus } from '@lc/db';
import { addDays, fmtDate, fromDbDate, nightsBetween, obligationsDue, parseHolidays, periodLabel, receiptRefError, statutoryStage, STATUTORY_LABEL, STATUTORY_PERMIT_KINDS, toDbDate, type IsoDate, type StatutoryKindCode } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';

export const COMPANY_ENTITY = 'COMPANY';
const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
// Đúng ngày hạn = 0 (nightsBetween không nhận hai ngày bằng nhau: trước 21/12/2026 lệnh nhắc hạn lỗi 400 đúng vào ngày hạn)
const daysLeft = (today: IsoDate, due: IsoDate) => (due === today ? 0 : due > today ? nightsBetween(today, due).length : -nightsBetween(due, today).length);
const horizon = () => {
  const n = Number(process.env.STATUTORY_HORIZON_DAYS ?? 100);
  return Number.isInteger(n) && n >= 30 && n <= 400 ? n : 100;
};
const holidays = () => parseHolidays(process.env.STATUTORY_HOLIDAYS);

export interface EntityScope {
  entityKey: string;
  name: string;
  taxCode: string | null;
  propertyIds: string[];
}

/**
 * Phase 129: lịch nghĩa vụ định kỳ theo pháp nhân (thuế GTGT, TNCN, TNDN, nhà thầu, BHXH, báo cáo tài chính)
 * và giấy phép bắt buộc theo cơ sở (ANTT, PCCC, ATTP, công bố hợp quy nước đóng chai) trên cùng một lịch.
 * Tự sinh kỳ theo hồ sơ kê khai của pháp nhân, nhắc trước 30 / 15 / 3 ngày và khi đến hạn (mỗi mốc một lần),
 * hoàn tất phải có số biên nhận; kỳ đã đóng không sửa, không xoá.
 */
@Injectable()
export class StatutoryService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Statutory');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.STATUTORY_CHECK_INTERVAL_MS ?? 6 * 3600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.runCheck().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Pháp nhân và các cơ sở thuộc pháp nhân; cơ sở chưa gắn pháp nhân riêng thuộc công ty mặc định */
  async entities(): Promise<EntityScope[]> {
    const props = await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true, organization: { select: { id: true, name: true, taxCode: true, isActive: true } } }, orderBy: { id: 'asc' } });
    const company = await this.prisma.companyProfile.findUnique({ where: { id: 'company' }, select: { name: true, taxCode: true } });
    const map = new Map<string, EntityScope>();
    for (const p of props) {
      const o = p.organization?.isActive ? p.organization : null;
      const key = o?.id ?? COMPANY_ENTITY;
      const e = map.get(key) ?? { entityKey: key, name: o?.name ?? company?.name ?? 'Công ty', taxCode: o?.taxCode ?? company?.taxCode ?? null, propertyIds: [] };
      e.propertyIds.push(p.id);
      map.set(key, e);
    }
    return [...map.values()];
  }

  /** Pháp nhân người dùng được xem: có quyền TAX.CALENDAR ở ít nhất một cơ sở của pháp nhân */
  async scopes(u: AuthUser) {
    return (await this.entities()).filter((e) => e.propertyIds.some((pid) => can(u, [Role.ACCOUNTANT, Role.MANAGER], pid) && hasPerm(u, 'TAX.CALENDAR', pid)));
  }

  private async scopeOf(u: AuthUser, entityKey: string) {
    const e = (await this.scopes(u)).find((x) => x.entityKey === entityKey);
    if (!e) throw new ForbiddenException('Cần quyền TAX.CALENDAR tại một cơ sở của pháp nhân này');
    return e;
  }

  private defaults(entityKey: string) {
    return { entityKey, vatPeriod: FilingPeriod.MONTHLY, pitPeriod: FilingPeriod.MONTHLY, fctEnabled: false, siEnabled: true, fiscalYearEndMonth: 12, citRateBp: null as number | null, isActive: true, updatedAt: null as Date | null, updatedBy: null as string | null };
  }

  async profiles(u: AuthUser) {
    const scopes = await this.scopes(u);
    const rows = await this.prisma.statutoryProfile.findMany({ where: { entityKey: { in: scopes.map((s) => s.entityKey) } } });
    return scopes.map((s) => ({ ...s, profile: rows.find((r) => r.entityKey === s.entityKey) ?? this.defaults(s.entityKey), saved: rows.some((r) => r.entityKey === s.entityKey) }));
  }

  async saveProfile(entityKey: string, dto: { vatPeriod: FilingPeriod; pitPeriod: FilingPeriod; fctEnabled: boolean; siEnabled: boolean; fiscalYearEndMonth: number; citRateBp?: number | null; isActive?: boolean }, u: AuthUser) {
    const scope = await this.scopeOf(u, entityKey);
    if (![3, 6, 9, 12].includes(dto.fiscalYearEndMonth)) throw new BadRequestException('Năm tài chính kết thúc vào cuối quý: tháng 3, 6, 9 hoặc 12');
    const saved = await this.prisma.$transaction(async (tx) => {
      const before = await tx.statutoryProfile.findUnique({ where: { entityKey } });
      const data = { vatPeriod: dto.vatPeriod, pitPeriod: dto.pitPeriod, fctEnabled: dto.fctEnabled, siEnabled: dto.siEnabled, fiscalYearEndMonth: dto.fiscalYearEndMonth, ...(dto.citRateBp !== undefined ? { citRateBp: dto.citRateBp } : {}), isActive: dto.isActive ?? true, updatedBy: u.username };
      const p = await tx.statutoryProfile.upsert({ where: { entityKey }, create: { entityKey, ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, propertyId: scope.propertyIds[0], action: 'statutory.profile', entity: 'statutory_profile', entityId: entityKey, before, after: p });
      return p;
    });
    await this.generate();
    return saved;
  }

  /** Sinh các kỳ có hạn trong khoảng nhìn trước (mặc định 100 ngày) cho mọi pháp nhân; chưa lưu hồ sơ thì dùng mặc định */
  async generate(now = new Date()) {
    const today = todayVN(now);
    const ents = await this.entities();
    const saved = await this.prisma.statutoryProfile.findMany();
    let created = 0;
    for (const e of ents) {
      const p = saved.find((x) => x.entityKey === e.entityKey) ?? this.defaults(e.entityKey);
      if (!p.isActive) continue;
      const due = obligationsDue(p, today, horizon(), holidays());
      if (!due.length) continue;
      const r = await this.prisma.statutoryObligation.createMany({ data: due.map((d) => ({ entityKey: e.entityKey, kind: d.kind as StatutoryKind, period: d.period, dueDate: toDbDate(d.dueDate), legalDueDate: toDbDate(d.dueDate) })), skipDuplicates: true });
      created += r.count;
    }
    return created;
  }

  /** Sinh kỳ mới rồi nhắc các kỳ đang mở chạm mốc 30 / 15 / 3 ngày hoặc đến hạn (mỗi mốc một lần) */
  async runCheck(now = new Date()) {
    const unlock = await this.redis.tryLock('statutory-check', 120_000);
    if (!unlock) return { generated: 0, alerted: 0, busy: true };
    try {
      const generated = await this.generate(now);
      const today = todayVN(now);
      const open = await this.prisma.statutoryObligation.findMany({ where: { status: StatutoryStatus.OPEN, dueDate: { lte: toDbDate(addDays(today, 31)) } }, include: { alerts: true } });
      const ents = await this.entities();
      let alerted = 0;
      for (const o of open) {
        const left = daysLeft(today, fromDbDate(o.dueDate));
        const stage = statutoryStage(left);
        if (stage === null || o.alerts.some((a) => a.stage <= stage)) continue;
        const r = await this.prisma.statutoryAlert.createMany({ data: [{ obligationId: o.id, stage, daysLeft: left }], skipDuplicates: true });
        if (!r.count) continue;
        alerted++;
        const ent = ents.find((e) => e.entityKey === o.entityKey);
        const title = left < 0 ? `${STATUTORY_LABEL[o.kind as StatutoryKindCode]} kỳ ${periodLabel(o.period)}: quá hạn ${-left} ngày (hạn ${fmtDate(fromDbDate(o.dueDate))})` : left === 0 ? `${STATUTORY_LABEL[o.kind as StatutoryKindCode]} kỳ ${periodLabel(o.period)}: hạn hôm nay` : `${STATUTORY_LABEL[o.kind as StatutoryKindCode]} kỳ ${periodLabel(o.period)}: còn ${left} ngày (hạn ${fmtDate(fromDbDate(o.dueDate))})`;
        const payload = { kind: 'statutory.due', obligationId: o.id, entityKey: o.entityKey, entity: ent?.name ?? null, obligation: o.kind, period: o.period, dueDate: fromDbDate(o.dueDate), daysLeft: left, stage, severity: stage <= 3 ? 'HIGH' : 'MEDIUM', title };
        if (ent) this.rt?.emit(ent.propertyIds.map((p) => `property:${p}`), 'statutory.due', payload);
        const url = process.env.COMPLIANCE_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
        const sent = url ? await this.hooks?.enqueue('statutory.due', url, payload).catch((e) => (this.log.warn(`Không gửi được nhắc hạn: ${(e as Error).message}`), null)) : null;
        if (sent) await this.prisma.statutoryAlert.update({ where: { obligationId_stage: { obligationId: o.id, stage } }, data: { notifiedAt: new Date() } });
      }
      return { generated, alerted };
    } finally {
      await unlock();
    }
  }

  /** Lịch: nghĩa vụ của pháp nhân người dùng được xem và giấy phép bắt buộc của các cơ sở thuộc các pháp nhân đó */
  async calendar(u: AuthUser, from?: string, to?: string) {
    const today = todayVN();
    const f = (from ?? addDays(today, -31)) as IsoDate;
    const t = (to ?? addDays(today, 120)) as IsoDate;
    if (f > t) throw new BadRequestException('Từ ngày phải trước đến ngày');
    const scopes = await this.scopes(u);
    const keys = scopes.map((s) => s.entityKey);
    const obligations = await this.prisma.statutoryObligation.findMany({
      where: { entityKey: { in: keys }, OR: [{ dueDate: { gte: toDbDate(f), lte: toDbDate(t) } }, { status: StatutoryStatus.OPEN, dueDate: { lt: toDbDate(f) } }] },
      include: { alerts: { orderBy: { stage: 'desc' } } },
      orderBy: [{ dueDate: 'asc' }, { kind: 'asc' }],
    });
    const pids = scopes.flatMap((s) => s.propertyIds);
    const permits = await this.prisma.complianceDocument.findMany({
      where: { propertyId: { in: pids }, isActive: true, kind: { in: [...STATUTORY_PERMIT_KINDS] }, expiryDate: { lte: toDbDate(addDays(t, 60)) } },
      include: { alerts: { orderBy: { stage: 'desc' } } },
      orderBy: { expiryDate: 'asc' },
    });
    const props = await this.prisma.property.findMany({ where: { id: { in: pids } }, select: { id: true, name: true, shortName: true } });
    const missing = await this.missingPermits(pids);
    const pname = (id: string) => { const p = props.find((x) => x.id === id); return p?.shortName || p?.name || id; };
    return {
      from: f,
      to: t,
      today,
      entities: scopes.map((s) => ({ entityKey: s.entityKey, name: s.name, taxCode: s.taxCode })),
      obligations: obligations.map((o) => {
        const due = fromDbDate(o.dueDate);
        return { ...o, dueDate: due, legalDueDate: fromDbDate(o.legalDueDate), daysLeft: daysLeft(today, due), label: STATUTORY_LABEL[o.kind as StatutoryKindCode], periodLabel: periodLabel(o.period), entity: scopes.find((s) => s.entityKey === o.entityKey)?.name ?? o.entityKey };
      }),
      permits: permits.map((d) => {
        const exp = fromDbDate(d.expiryDate);
        return { id: d.id, propertyId: d.propertyId, property: pname(d.propertyId), kind: d.kind, name: d.name, docNumber: d.docNumber, expiryDate: exp, daysLeft: daysLeft(today, exp), alerts: d.alerts };
      }),
      missingPermits: missing.map((m) => ({ ...m, property: pname(m.propertyId) })),
    };
  }

  /** Cơ sở chưa khai báo giấy phép bắt buộc (ANTT, PCCC) đang theo dõi: nhắc kế toán, quản lý nhập */
  private async missingPermits(pids: string[]) {
    const have = await this.prisma.complianceDocument.findMany({ where: { propertyId: { in: pids }, isActive: true, kind: { in: ['SECURITY_ORDER', 'FIRE_SAFETY'] } }, select: { propertyId: true, kind: true } });
    const out: { propertyId: string; kind: string }[] = [];
    for (const pid of pids) for (const k of ['SECURITY_ORDER', 'FIRE_SAFETY']) if (!have.some((h) => h.propertyId === pid && h.kind === k)) out.push({ propertyId: pid, kind: k });
    return out;
  }

  private async own(id: string, u: AuthUser) {
    const o = await this.prisma.statutoryObligation.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không có kỳ nghĩa vụ');
    const scope = await this.scopeOf(u, o.entityKey);
    if (o.status !== StatutoryStatus.OPEN) throw new ConflictException({ statusCode: 409, code: 'STATUTORY_CLOSED', message: 'Kỳ này đã đóng, không sửa được' });
    return { o, scope };
  }

  /** Hoàn tất: bắt buộc số biên nhận / mã giao dịch; bản scan (nếu có) là ảnh loại CERTIFICATE không công khai */
  async complete(id: string, dto: { receiptRef?: string; mediaId?: string; note?: string }, u: AuthUser) {
    const err = receiptRefError(dto.receiptRef);
    if (err) throw new BadRequestException({ statusCode: 400, code: 'RECEIPT_REQUIRED', message: err });
    const { o, scope } = await this.own(id, u);
    if (dto.mediaId) {
      const m = await this.prisma.mediaAsset.findUnique({ where: { id: dto.mediaId }, select: { category: true, propertyId: true } });
      if (!m || m.category !== MediaCategory.CERTIFICATE || (m.propertyId && !scope.propertyIds.includes(m.propertyId))) throw new BadRequestException('Bản scan biên nhận phải là tệp loại "Biên bản, chứng từ" của pháp nhân này');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.statutoryAlert.updateMany({ where: { obligationId: id, ackAt: null }, data: { ackAt: new Date(), ackBy: u.username } });
      const done = await tx.statutoryObligation.update({ where: { id }, data: { status: StatutoryStatus.COMPLETED, receiptRef: (dto.receiptRef ?? '').trim(), receiptMediaId: dto.mediaId ?? null, note: dto.note?.trim() || o.note, completedAt: new Date(), completedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: scope.propertyIds[0], action: 'statutory.complete', entity: 'statutory_obligation', entityId: id, before: { status: o.status }, after: { kind: o.kind, period: o.period, receiptRef: done.receiptRef, mediaId: done.receiptMediaId } });
      return done;
    });
  }

  /** Không phát sinh (ví dụ tháng không khấu trừ TNCN): ghi lý do, kỳ đóng lại */
  async notApplicable(id: string, reason: string, u: AuthUser) {
    if ((reason ?? '').trim().length < 10) throw new BadRequestException('Ghi lý do không phát sinh (ít nhất 10 ký tự)');
    const { o, scope } = await this.own(id, u);
    return this.prisma.$transaction(async (tx) => {
      await tx.statutoryAlert.updateMany({ where: { obligationId: id, ackAt: null }, data: { ackAt: new Date(), ackBy: u.username } });
      const done = await tx.statutoryObligation.update({ where: { id }, data: { status: StatutoryStatus.NOT_APPLICABLE, note: reason.trim(), completedAt: new Date(), completedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: scope.propertyIds[0], action: 'statutory.not_applicable', entity: 'statutory_obligation', entityId: id, after: { kind: o.kind, period: o.period, reason: reason.trim() } });
      return done;
    });
  }

  /** Đổi hạn khi luật hoặc cơ quan thuế đổi (gia hạn, nghỉ bù): có lý do; mốc nhắc tính lại theo hạn mới */
  async changeDue(id: string, dto: { dueDate: string; reason: string }, u: AuthUser) {
    const { o, scope } = await this.own(id, u);
    const legal = fromDbDate(o.legalDueDate);
    if (dto.dueDate !== legal && (dto.reason ?? '').trim().length < 10) throw new BadRequestException('Ghi lý do đổi hạn (ít nhất 10 ký tự), ví dụ văn bản gia hạn, lịch nghỉ bù');
    return this.prisma.$transaction(async (tx) => {
      await tx.statutoryAlert.deleteMany({ where: { obligationId: id } });
      const x = await tx.statutoryObligation.update({ where: { id }, data: { dueDate: toDbDate(dto.dueDate as IsoDate), dueChangeReason: dto.dueDate === legal ? null : dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: scope.propertyIds[0], action: 'statutory.due_change', entity: 'statutory_obligation', entityId: id, before: { dueDate: fromDbDate(o.dueDate) }, after: { dueDate: dto.dueDate, reason: dto.reason } });
      return { ...x, dueDate: fromDbDate(x.dueDate), legalDueDate: legal };
    });
  }

  async ackAlert(alertId: string, u: AuthUser) {
    const a = await this.prisma.statutoryAlert.findUnique({ where: { id: alertId }, include: { obligation: { select: { entityKey: true } } } });
    if (!a) throw new NotFoundException('Không có nhắc hạn');
    await this.scopeOf(u, a.obligation.entityKey);
    return this.prisma.statutoryAlert.update({ where: { id: alertId }, data: { ackAt: new Date(), ackBy: u.username } });
  }
}
