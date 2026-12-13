import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { AutomationTrigger, GuestRequestKind, Prisma, ReservationStatus } from '@lc/db';
import {
  AMENITY_PACKAGES, AUTOMATION_TRIGGER_LABEL, describeRule, evaluateRule, fromDbDate, nightsBetween, NOTIFY_DEPARTMENT_LABEL, renderAutomationMessage, validateRuleDef,
  type AutomationActionCode, type AutomationTriggerCode, type Facts, type IsoDate, type RuleAction, type RuleCondition, type RuleDef,
} from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export interface RuleInput { code?: string; name: string; trigger: string; match?: string; conditions: RuleCondition[]; actions: RuleAction[]; maxRunsPerDay?: number }
type Ctx = { facts: Facts; reservationId: string | null; guestId: string | null; roomId: string | null; checkIn: IsoDate | null; label: string };

const enabled = () => process.env.AUTOMATION_ENABLED !== 'off';
/** Đầu ngày địa phương (UTC+7) để đếm số lần chạy trong ngày */
const dayStart = (now = new Date()) => new Date(`${new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10)}T00:00:00+07:00`);

/**
 * Phase 124: quy tắc tự động của từng cơ sở ("khi … nếu … thì …"). Chỉ chạy các hành động duyệt sẵn, không có hành động nào
 * đụng tới tiền, giá, folio, giảm giá hay ngưỡng duyệt; điều kiện là dữ liệu khai báo (không có mã, không có biểu thức tự do).
 * Mỗi quy tắc chạy tối đa một lần cho mỗi sự kiện, đối tượng và có trần số lần mỗi ngày. Sửa = phiên bản mới; không xoá.
 * Chạy sau khi giao dịch gốc đã commit và không bao giờ làm hỏng thao tác của người dùng.
 */
@Injectable()
export class AutomationService {
  private readonly log = new Logger('Automation');
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  /** Gọi từ các nơi phát sinh sự kiện, sau commit. Không ném lỗi. */
  fire(trigger: AutomationTriggerCode, propertyId: string, entityId: string): void {
    if (!enabled()) return;
    void this.run(trigger, propertyId, entityId).catch((e) => this.log.warn(`Quy tắc tự động ${trigger} ${entityId}: ${(e as Error).message}`));
  }

  async run(trigger: AutomationTriggerCode, propertyId: string, entityId: string) {
    const rules = await this.prisma.automationRule.findMany({ where: { propertyId, trigger: trigger as AutomationTrigger, isActive: true }, orderBy: { createdAt: 'asc' } });
    if (!rules.length) return [];
    const ctx = await this.context(trigger, propertyId, entityId);
    if (!ctx) return [];
    const out: { rule: string; matched: boolean; results?: unknown[] }[] = [];
    for (const rule of rules) {
      const def = { trigger, match: rule.match, conditions: rule.conditions as unknown as RuleCondition[] };
      if (!evaluateRule(def, ctx.facts)) { out.push({ rule: rule.code, matched: false }); continue; }
      // đổi trạng thái phòng: mỗi quy tắc, phòng, trạng thái một lần mỗi ngày kinh doanh
      const dedupeKey = trigger === 'ROOM_STATUS_CHANGED' ? `${rule.id}:${trigger}:${entityId}:${ctx.facts.toStatus}:${ctx.checkIn}` : `${rule.id}:${trigger}:${entityId}`;
      if (await this.prisma.automationRun.findUnique({ where: { dedupeKey }, select: { id: true } })) continue;
      const today = await this.prisma.automationRun.count({ where: { ruleId: rule.id, at: { gte: dayStart() } } });
      if (today >= rule.maxRunsPerDay) { this.log.warn(`Quy tắc ${rule.code} đã chạy ${today} lần hôm nay (trần ${rule.maxRunsPerDay}), bỏ qua`); continue; }
      const results: { kind: string; ok: boolean; detail: string }[] = [];
      for (const a of rule.actions as unknown as RuleAction[]) {
        try {
          results.push({ kind: a.kind, ok: true, detail: await this.act(a, propertyId, ctx) });
        } catch (e) {
          results.push({ kind: a.kind, ok: false, detail: (e as Error).message.slice(0, 200) });
        }
      }
      try {
        await this.prisma.automationRun.create({ data: { ruleId: rule.id, propertyId, trigger: trigger as AutomationTrigger, entity: trigger === 'ROOM_STATUS_CHANGED' ? 'room' : trigger === 'PAYMENT_RECEIVED' ? 'payment' : 'reservation', entityId, dedupeKey, results: results as unknown as Prisma.InputJsonValue, ok: results.every((r) => r.ok) } });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      }
      out.push({ rule: rule.code, matched: true, results });
    }
    return out;
  }

  /** Dữ liệu của sự kiện để so điều kiện: chỉ các trường khai báo trong TRIGGER_FIELDS */
  private async context(trigger: AutomationTriggerCode, propertyId: string, entityId: string): Promise<Ctx | null> {
    if (trigger === 'ROOM_STATUS_CHANGED') {
      const room = await this.prisma.room.findUnique({ where: { id: entityId }, select: { id: true, number: true, propertyId: true, hkStatus: true, roomType: { select: { code: true } }, property: { select: { businessDate: true } } } });
      if (!room || room.propertyId !== propertyId) return null;
      const arr = await this.prisma.reservationRoom.findFirst({ where: { roomId: room.id, reservation: { checkIn: room.property.businessDate, status: ReservationStatus.CONFIRMED } }, select: { reservation: { select: { id: true, code: true, eta: true, guestId: true, guest: { select: { fullName: true, vip: true } } } } } });
      const r = arr?.reservation;
      return {
        facts: { toStatus: room.hkStatus, roomTypeCode: room.roomType.code, roomNumber: room.number, arrivalToday: !!r, arrivalVip: !!r?.guest.vip, room: room.number, code: r?.code ?? null, guest: r?.guest.fullName ?? null, eta: r?.eta ?? null },
        reservationId: r?.id ?? null, guestId: r?.guestId ?? null, roomId: room.id, checkIn: fromDbDate(room.property.businessDate), label: `phòng ${room.number}`,
      };
    }
    if (trigger === 'PAYMENT_RECEIVED') {
      const p = await this.prisma.payment.findUnique({ where: { id: entityId }, select: { amount: true, method: true, propertyId: true, folio: { select: { reservationId: true } } } });
      if (!p || p.propertyId !== propertyId || p.amount <= 0n) return null;
      const r = p.folio.reservationId ? await this.prisma.reservation.findUnique({ where: { id: p.folio.reservationId }, select: { id: true, code: true, guestId: true, guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } } } }) : null;
      return { facts: { amount: Number(p.amount), method: p.method, code: r?.code ?? null, guest: r?.guest.fullName ?? null, room: r?.rooms.map((x) => x.room.number).join(', ') ?? null }, reservationId: r?.id ?? null, guestId: r?.guestId ?? null, roomId: null, checkIn: null, label: r ? `đặt phòng ${r.code}` : 'khoản thu' };
    }
    const r = await this.prisma.reservation.findUnique({
      where: { id: entityId },
      select: {
        id: true, code: true, propertyId: true, checkIn: true, checkOut: true, createdAt: true, adults: true, children: true, channel: true, mealPlan: true, eta: true, earlyCheckIn: true, specialRequest: true, guestId: true,
        guest: { select: { fullName: true, vip: true, tags: true, nationality: true } },
        rooms: { select: { roomId: true, ratePerNight: true, room: { select: { number: true, roomType: { select: { code: true } } } } } },
      },
    });
    if (!r || r.propertyId !== propertyId) return null;
    const checkIn = fromDbDate(r.checkIn);
    const nights = nightsBetween(checkIn, fromDbDate(r.checkOut)).length;
    const src = await this.prisma.bookingSource.findUnique({ where: { propertyId_name: { propertyId, name: r.channel } }, select: { kind: true } });
    const repeat = await this.prisma.reservation.count({ where: { guestId: r.guestId, id: { not: r.id }, status: ReservationStatus.CHECKED_OUT } });
    const created = new Date(r.createdAt.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
    const lead = Math.max(0, Math.round((Date.parse(checkIn) - Date.parse(created)) / 86_400_000));
    const revenue = r.rooms.reduce((a, x) => a + x.ratePerNight * BigInt(nights), 0n);
    return {
      facts: {
        guestVip: r.guest.vip ?? '', guestTags: r.guest.tags, repeatGuest: repeat > 0, nationality: r.guest.nationality, nights, adults: r.adults, children: r.children,
        channelKind: src?.kind ?? 'OTHER', channel: r.channel, roomTypeCode: r.rooms[0]?.room.roomType.code ?? null, mealPlan: r.mealPlan, roomRevenue: Number(revenue), leadDays: lead,
        eta: r.eta, earlyCheckIn: r.earlyCheckIn, specialRequest: r.specialRequest,
        code: r.code, guest: r.guest.fullName, room: r.rooms.map((x) => x.room.number).join(', '),
      },
      reservationId: r.id, guestId: r.guestId, roomId: r.rooms[0]?.roomId ?? null, checkIn, label: `đặt phòng ${r.code}`,
    };
  }

  /** Thực hiện một hành động duyệt sẵn. Không hành động nào ghi folio, giá, thanh toán. */
  private async act(a: RuleAction, propertyId: string, ctx: Ctx): Promise<string> {
    const p = a.params ?? {};
    switch (a.kind as AutomationActionCode) {
      case 'ADD_GUEST_TAG': {
        if (!ctx.guestId) return 'Không có hồ sơ khách';
        const tag = String(p.tag).trim();
        const g = await this.prisma.guest.findUniqueOrThrow({ where: { id: ctx.guestId }, select: { tags: true, anonymizedAt: true } });
        if (g.anonymizedAt) return 'Hồ sơ đã ẩn danh, bỏ qua';
        if (g.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return `Đã có nhãn ${tag}`;
        await this.prisma.guest.update({ where: { id: ctx.guestId }, data: { tags: { push: tag } } });
        await this.audit.log(this.prisma, { actor: 'automation', propertyId, action: 'guest.tag_add', entity: 'guest', entityId: ctx.guestId, after: { tag, by: 'automation', reservationId: ctx.reservationId } });
        return `Gắn nhãn ${tag}`;
      }
      case 'NOTIFY': {
        const dept = String(p.department);
        const message = renderAutomationMessage(String(p.message), ctx.facts);
        this.rt?.emit([`property:${propertyId}`], 'automation.notify', { department: dept, departmentLabel: NOTIFY_DEPARTMENT_LABEL[dept as keyof typeof NOTIFY_DEPARTMENT_LABEL], message, urgent: p.urgent === true, reservationId: ctx.reservationId });
        return `Báo ${NOTIFY_DEPARTMENT_LABEL[dept as keyof typeof NOTIFY_DEPARTMENT_LABEL] ?? dept}: ${message}`;
      }
      case 'AMENITY_REQUEST': {
        const pkg = AMENITY_PACKAGES.find((x) => x.code === p.amenity)!;
        if (!ctx.reservationId || !ctx.roomId) return 'Đặt phòng chưa xếp phòng, chưa tạo yêu cầu';
        const preset = `AMENITY_${pkg.code}`;
        const dup = await this.prisma.guestRequest.findFirst({ where: { reservationId: ctx.reservationId, preset }, select: { id: true } });
        if (dup) return `Đã có yêu cầu ${pkg.vi}`;
        // hạn tiếp nhận: trưa ngày khách đến (đặt trước), hoặc 60 phút (khách đã nhận phòng)
        const due = ctx.checkIn ? new Date(Math.max(Date.now() + 60 * 60_000, Date.parse(`${ctx.checkIn}T12:00:00+07:00`))) : new Date(Date.now() + 60 * 60_000);
        const room = await this.prisma.room.findUniqueOrThrow({ where: { id: ctx.roomId }, select: { number: true } });
        const r = await this.prisma.guestRequest.create({ data: { propertyId, roomId: ctx.roomId, reservationId: ctx.reservationId, kind: pkg.kind === 'FNB' ? GuestRequestKind.FNB : GuestRequestKind.HOUSEKEEPING, preset, message: [pkg.vi, typeof p.note === 'string' ? p.note.trim() : ''].filter(Boolean).join(': ') + ' (quy tắc tự động, không tính tiền)', slaDueAt: due } });
        this.rt?.emit([`property:${propertyId}`], 'guest.request', { id: r.id, kind: r.kind, preset, label: pkg.vi, room: room.number, propertyId, message: r.message, preferredTime: null, createdAt: r.createdAt, slaDueAt: r.slaDueAt });
        return `Yêu cầu ${pkg.vi} phòng ${room.number}`;
      }
      case 'HK_PRIORITY': {
        if (!ctx.reservationId) return 'Không có đặt phòng';
        await this.prisma.reservation.update({ where: { id: ctx.reservationId }, data: { earlyCheckIn: true } });
        this.rt?.emit([`property:${propertyId}`], 'hk.queue', { reservationId: ctx.reservationId });
        return 'Đánh dấu xin nhận phòng sớm (buồng phòng dọn trước)';
      }
      default:
        throw new BadRequestException(`Hành động không duyệt sẵn: ${a.kind}`);
    }
  }

  // ---------------------------------------------------------------- quản lý quy tắc

  private need(u: AuthUser, pid: string) {
    if (!hasPerm(u, 'SYS.AUTOMATION', pid)) throw new ForbiddenException('Cần quyền SYS.AUTOMATION');
  }

  async list(pid: string, u: AuthUser) {
    this.need(u, pid);
    const rules = await this.prisma.automationRule.findMany({ where: { propertyId: pid }, orderBy: [{ code: 'asc' }, { version: 'desc' }] });
    const runs = await this.prisma.automationRun.findMany({ where: { propertyId: pid }, orderBy: { at: 'desc' }, take: 50, include: { rule: { select: { code: true, name: true, version: true } } } });
    const counts = new Map((await this.prisma.automationRun.groupBy({ by: ['ruleId'], where: { propertyId: pid, at: { gte: dayStart() } }, _count: { _all: true } })).map((c) => [c.ruleId, c._count._all]));
    return {
      enabled: enabled(),
      rules: rules.map((r) => ({
        id: r.id, code: r.code, version: r.version, name: r.name, trigger: r.trigger, triggerLabel: AUTOMATION_TRIGGER_LABEL[r.trigger as AutomationTriggerCode], match: r.match,
        conditions: r.conditions, actions: r.actions, maxRunsPerDay: r.maxRunsPerDay, isActive: r.isActive, createdBy: r.createdBy, createdAt: r.createdAt.toISOString(),
        deactivatedBy: r.deactivatedBy, deactivatedAt: r.deactivatedAt?.toISOString() ?? null, runsToday: counts.get(r.id) ?? 0,
        description: describeRule({ trigger: r.trigger, match: r.match, conditions: r.conditions as unknown as RuleCondition[], actions: r.actions as unknown as RuleAction[] }),
      })),
      runs: runs.map((x) => ({ id: x.id, at: x.at.toISOString(), rule: `${x.rule.code} v${x.rule.version}`, ruleName: x.rule.name, trigger: x.trigger, entity: x.entity, entityId: x.entityId, ok: x.ok, results: x.results })),
    };
  }

  /** Tạo quy tắc mới hoặc phiên bản mới của mã quy tắc đã có (bản cũ ngừng, giữ lịch sử) */
  async save(pid: string, dto: RuleInput, u: AuthUser) {
    this.need(u, pid);
    const def: RuleDef = { trigger: dto.trigger, match: dto.match ?? 'ALL', conditions: dto.conditions ?? [], actions: dto.actions ?? [] };
    const errors = validateRuleDef(def);
    if (errors.length) throw new BadRequestException(errors);
    const max = dto.maxRunsPerDay ?? 200;
    if (!Number.isInteger(max) || max < 1 || max > 1000) throw new BadRequestException('Số lần chạy tối đa mỗi ngày 1–1000');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'automation:' + pid}))`;
      let code = dto.code?.trim().toUpperCase();
      let version = 1;
      let before: unknown = null;
      if (code) {
        const last = await tx.automationRule.findFirst({ where: { propertyId: pid, code }, orderBy: { version: 'desc' } });
        if (!last) throw new NotFoundException(`Không có quy tắc ${code}`);
        version = last.version + 1;
        before = { version: last.version, conditions: last.conditions, actions: last.actions, match: last.match, isActive: last.isActive };
        await tx.automationRule.updateMany({ where: { propertyId: pid, code, isActive: true }, data: { isActive: false, deactivatedBy: u.username, deactivatedAt: new Date() } });
      } else {
        const n = await tx.automationRule.findMany({ where: { propertyId: pid }, distinct: ['code'], select: { code: true } });
        code = `QT${String(n.length + 1).padStart(3, '0')}`;
      }
      const row = await tx.automationRule.create({ data: { propertyId: pid, code, version, name: dto.name.trim(), trigger: def.trigger as AutomationTrigger, match: def.match!, conditions: def.conditions as unknown as Prisma.InputJsonValue, actions: def.actions as unknown as Prisma.InputJsonValue, maxRunsPerDay: max, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: version === 1 ? 'automation.create' : 'automation.new_version', entity: 'automation_rule', entityId: row.id, before, after: { code, version, name: row.name, rule: describeRule(def), maxRunsPerDay: max } });
      return { id: row.id, code, version };
    });
  }

  async deactivate(id: string, u: AuthUser) {
    const r = await this.prisma.automationRule.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không có quy tắc');
    this.need(u, r.propertyId);
    if (!r.isActive) throw new ConflictException('Quy tắc đã ngừng');
    await this.prisma.$transaction(async (tx) => {
      await tx.automationRule.update({ where: { id }, data: { isActive: false, deactivatedBy: u.username, deactivatedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'automation.deactivate', entity: 'automation_rule', entityId: id, after: { code: r.code, version: r.version } });
    });
    return { id, isActive: false };
  }

  /** Thử quy tắc (chưa lưu) với một đặt phòng có sẵn: khớp hay không, sẽ làm gì. Không thực hiện hành động nào. */
  async preview(pid: string, dto: RuleInput & { reservationCode: string }, u: AuthUser) {
    this.need(u, pid);
    const def: RuleDef = { trigger: dto.trigger, match: dto.match ?? 'ALL', conditions: dto.conditions ?? [], actions: dto.actions ?? [] };
    const errors = validateRuleDef(def);
    if (errors.length) return { errors, matched: false, facts: null, description: null };
    if (!['RESERVATION_CREATED', 'RESERVATION_CHECKED_IN', 'RESERVATION_CHECKED_OUT'].includes(def.trigger)) throw new BadRequestException('Thử với đặt phòng chỉ dùng cho sự kiện của đặt phòng');
    const res = await this.prisma.reservation.findFirst({ where: { propertyId: pid, code: dto.reservationCode.trim().toUpperCase() }, select: { id: true } });
    if (!res) throw new NotFoundException(`Không có đặt phòng ${dto.reservationCode} ở cơ sở này`);
    const ctx = (await this.context(def.trigger as AutomationTriggerCode, pid, res.id))!;
    const matched = evaluateRule(def, ctx.facts);
    const { guest: _g, ...facts } = ctx.facts;
    return { errors: [], matched, facts, description: describeRule(def) };
  }
}
