import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { HousekeepingStatus, KeyCredentialStatus, LockCardKind, OccupancySignalKind, OccupancySignalStatus, Prisma, ReservationStatus } from '@lc/db';
import { addDays, fromDbDate, isNightHour, OCCUPANCY_SIGNAL_LABEL, PMS_STATE_LABEL, roomSeverity, toDbDate, utilitySpike, type IsoDate, type OccupancySignalKindCode } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { ClearSignalDto, FoundUsedDto, LockEventDto, SignalListQuery } from './dto';

const cfg = () => ({
  graceMin: Math.max(0, Number(process.env.INTEGRITY_GRACE_MIN ?? 30) || 0),
  night: process.env.INTEGRITY_NIGHT_HOURS || '22-6',
  spikePct: Number(process.env.ROOM_UTILITY_SPIKE_PCT ?? 50) || 50,
  minUsage: Number(process.env.ROOM_UTILITY_MIN_USAGE ?? 1) || 1,
  webhook: process.env.INTEGRITY_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL || null,
});
/** Ngày địa phương (UTC+7) của một thời điểm */
const localDate = (at: Date) => new Date(at.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const ACTIVE_STAY: ReservationStatus[] = [ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];

interface NewSignal {
  propertyId: string; roomId: string; roomNumber: string; kind: OccupancySignalKindCode; occurredAt: Date; businessDate: IsoDate;
  pmsState: string; reservationId?: string | null; detail: Record<string, unknown>; dedupeKey: string;
}

/**
 * Phase 123: đối chiếu hoạt động thực tế của phòng (lượt mở khoá, buồng phòng báo đã có người dùng, điện / nước của phòng,
 * thẻ chưa thu hồi) với trạng thái trên PMS. Phòng trống / huỷ / không đến / đã trả mà có dấu hiệu mạnh thì báo ngay
 * CRITICAL_UNBILLED_OCCUPANCY (cảnh báo bảo mật, realtime, webhook). Dấu hiệu yếu một mình chỉ để giải trình.
 */
@Injectable()
export class OccupancyIntegrityService {
  private readonly log = new Logger('OccupancyIntegrity');
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  /** Trạng thái PMS của phòng tại một thời điểm: có khách đang ở (kể cả vừa trả trong khoảng ân hạn) hay không */
  async roomStateAt(roomId: string, at: Date): Promise<{ inHouse: boolean; pmsState: string; reservationId: string | null }> {
    const d = localDate(at);
    const prev = addDays(d, -1);
    const graceMs = cfg().graceMin * 60_000;
    const nights = await this.prisma.roomNight.findMany({
      where: { roomId, night: { in: [toDbDate(prev), toDbDate(d)] }, reservationRoomId: { not: null } },
      select: { night: true, reservationRoom: { select: { reservation: { select: { id: true, status: true, checkedOutAt: true } } } } },
    });
    for (const n of nights) {
      const r = n.reservationRoom!.reservation;
      if (r.status === ReservationStatus.CHECKED_IN) return { inHouse: true, pmsState: 'IN_HOUSE', reservationId: r.id };
      if (r.status === ReservationStatus.CHECKED_OUT && r.checkedOutAt && r.checkedOutAt.getTime() + graceMs >= at.getTime()) return { inHouse: true, pmsState: 'IN_HOUSE', reservationId: r.id };
    }
    // đặt phòng huỷ / không đến đã trả đêm về kho: tìm theo dòng phòng để ghi đúng ngữ cảnh
    const rr = await this.prisma.reservationRoom.findFirst({
      where: { roomId, reservation: { checkIn: { lte: toDbDate(d) }, checkOut: { gte: toDbDate(prev) } } },
      orderBy: { reservation: { checkIn: 'desc' } },
      select: { reservation: { select: { id: true, status: true } } },
    });
    const s = rr?.reservation.status;
    const pmsState = s === ReservationStatus.CANCELLED ? 'CANCELLED' : s === ReservationStatus.NO_SHOW ? 'NO_SHOW' : s === ReservationStatus.CHECKED_OUT ? 'CHECKED_OUT' : 'VACANT';
    return { inHouse: false, pmsState, reservationId: pmsState === 'VACANT' ? null : (rr?.reservation.id ?? null) };
  }

  /** Nhận lượt mở khoá (API của hệ thống khoá, tệp CSV hoặc nhập tay) rồi đối chiếu ngay */
  async ingest(pid: string, events: LockEventDto[], source: 'API' | 'CSV' | 'MANUAL', u: AuthUser) {
    if (!hasPerm(u, 'SEC.LOCK.IMPORT', pid)) throw new ForbiddenException('Cần quyền SEC.LOCK.IMPORT');
    if (!events.length) throw new BadRequestException('Không có lượt mở khoá nào');
    const rooms = new Map((await this.prisma.room.findMany({ where: { propertyId: pid }, select: { id: true, number: true } })).map((r) => [r.number.trim().toUpperCase(), r]));
    const unknown = new Set<string>();
    let imported = 0;
    let duplicates = 0;
    const signals: string[] = [];
    const c = cfg();
    for (const e of events) {
      const room = rooms.get(e.roomNumber.trim().toUpperCase());
      if (!room) { unknown.add(e.roomNumber); continue; }
      const at = new Date(e.occurredAt);
      if (Number.isNaN(at.getTime())) throw new BadRequestException(`Giờ mở khoá không hợp lệ: ${e.occurredAt}`);
      if (at.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException(`Giờ mở khoá ở tương lai: ${e.occurredAt}`);
      const kind = (e.cardKind ?? 'UNKNOWN') as LockCardKind;
      const dedupeKey = e.dedupeKey?.trim() || createHash('sha256').update([pid, room.number, at.toISOString(), kind, e.credentialRef ?? ''].join('|')).digest('hex').slice(0, 40);
      try {
        await this.prisma.lockAccessEvent.create({ data: { propertyId: pid, roomId: room.id, roomNumber: room.number, occurredAt: at, cardKind: kind, credentialRef: e.credentialRef?.trim() || null, source, dedupeKey: `${pid}:${dedupeKey}`, importedBy: u.username } });
        imported++;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') { duplicates++; continue; }
        throw err;
      }
      if (kind === LockCardKind.UNKNOWN) continue;
      const guest = kind === LockCardKind.GUEST;
      if (!guest && !isNightHour(at, c.night)) continue;
      const st = await this.roomStateAt(room.id, at);
      if (st.inHouse) continue;
      const sig = await this.raise({
        propertyId: pid, roomId: room.id, roomNumber: room.number, kind: guest ? 'LOCK_GUEST' : 'LOCK_STAFF_NIGHT', occurredAt: at, businessDate: localDate(new Date(at.getTime() - 6 * 3600_000)),
        pmsState: st.pmsState, reservationId: st.reservationId, detail: { cardKind: kind, credentialRef: e.credentialRef ?? null, source }, dedupeKey: `lock:${pid}:${dedupeKey}`,
      });
      if (sig) signals.push(sig);
    }
    await this.audit.log(this.prisma, { actor: u.username, propertyId: pid, action: 'integrity.lock_import', entity: 'lock_access_event', after: { source, received: events.length, imported, duplicates, unknownRooms: [...unknown], signals: signals.length } });
    return { imported, duplicates, unknownRooms: [...unknown], signals: signals.length };
  }

  /** Buồng phòng báo phòng trống có dấu hiệu đã có người ở (giường nằm, khăn dùng, rác) */
  async foundUsed(roomId: string, dto: FoundUsedDto, u: AuthUser) {
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: { id: true, number: true, propertyId: true } });
    if (!room) throw new NotFoundException('Không có phòng');
    if (!hasPerm(u, 'HK.STATUS', room.propertyId)) throw new ForbiddenException('Cần quyền HK.STATUS');
    const now = new Date();
    const st = await this.roomStateAt(room.id, now);
    if (st.inHouse) throw new ConflictException('Phòng đang có khách ở trên PMS, không phải phòng trống');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: room.propertyId }, select: { businessDate: true } });
    const id = await this.raise({
      propertyId: room.propertyId, roomId: room.id, roomNumber: room.number, kind: 'HK_FOUND_USED', occurredAt: now, businessDate: fromDbDate(prop.businessDate),
      pmsState: st.pmsState, reservationId: st.reservationId, detail: { note: dto.note.trim(), reportedBy: u.username }, dedupeKey: `hk:${room.id}:${now.getTime()}`,
    });
    await this.audit.log(this.prisma, { actor: u.username, propertyId: room.propertyId, action: 'integrity.found_used', entity: 'room', entityId: room.id, after: { room: room.number, pmsState: st.pmsState, note: dto.note.trim() } });
    return { signalId: id, room: room.number, pmsState: st.pmsState };
  }

  /**
   * Quét hằng đêm sau Night Audit (ngày kinh doanh vừa chốt): thẻ còn hiệu lực của đặt phòng đã huỷ / không đến / đã trả,
   * điện / nước của phòng trống tăng bất thường (công tơ riêng phòng: mã công tơ = số phòng), phòng trống đã sạch bị chuyển bẩn.
   */
  async nightly(pid: string, bdIso: IsoDate) {
    const bd = toDbDate(bdIso);
    let raised = 0;
    const c = cfg();
    // 1. Thẻ chưa thu hồi
    const active = await this.prisma.keyCredential.findMany({ where: { propertyId: pid, status: KeyCredentialStatus.ACTIVE }, select: { id: true, roomId: true, roomNumber: true, reservationId: true } });
    const closed = new Map((await this.prisma.reservation.findMany({ where: { id: { in: [...new Set(active.map((k) => k.reservationId))] }, status: { in: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW, ReservationStatus.CHECKED_OUT] } }, select: { id: true, status: true, code: true } })).map((r) => [r.id, r]));
    for (const k of active) {
      const r = closed.get(k.reservationId);
      if (!r) continue;
      const st = r.status === ReservationStatus.CANCELLED ? 'CANCELLED' : r.status === ReservationStatus.NO_SHOW ? 'NO_SHOW' : 'CHECKED_OUT';
      if (await this.raise({ propertyId: pid, roomId: k.roomId, roomNumber: k.roomNumber, kind: 'KEY_NOT_REVOKED', occurredAt: new Date(), businessDate: bdIso, pmsState: st, reservationId: k.reservationId, detail: { credentialId: k.id, reservation: r.code }, dedupeKey: `key:${k.id}` })) raised++;
    }
    // phòng trống đêm bd (không có khách ở / đã ở) dùng cho 2 và 3
    const rooms = await this.prisma.room.findMany({ where: { propertyId: pid, isActive: true }, select: { id: true, number: true } });
    const occupied = new Set((await this.prisma.roomNight.findMany({ where: { propertyId: pid, night: bd, reservationRoom: { reservation: { status: { in: ACTIVE_STAY } } } }, select: { roomId: true } })).map((n) => n.roomId));
    const vacant = rooms.filter((r) => !occupied.has(r.id));
    // 2. Điện / nước của phòng trống
    if (vacant.length) {
      const byNumber = new Map(vacant.map((r) => [r.number, r]));
      const today = await this.prisma.utilityReading.findMany({ where: { propertyId: pid, readingDate: bd, meterCode: { in: [...byNumber.keys()] }, usage: { not: null } }, select: { meter: true, meterCode: true, usage: true } });
      for (const t of today) {
        const hist = await this.prisma.utilityReading.findMany({ where: { propertyId: pid, meter: t.meter, meterCode: t.meterCode, readingDate: { lt: bd, gte: toDbDate(addDays(bdIso, -14)) }, usage: { not: null } }, select: { usage: true } });
        const baseline = hist.length ? hist.reduce((a, h) => a + Number(h.usage), 0) / hist.length : 0;
        const usage = Number(t.usage);
        if (!utilitySpike(usage, baseline, c.spikePct, c.minUsage)) continue;
        const r = byNumber.get(t.meterCode)!;
        const st = await this.roomStateAt(r.id, new Date(`${bdIso}T15:00:00Z`));
        if (st.inHouse) continue;
        if (await this.raise({ propertyId: pid, roomId: r.id, roomNumber: r.number, kind: 'UTILITY_SPIKE', occurredAt: new Date(`${bdIso}T16:59:00Z`), businessDate: bdIso, pmsState: st.pmsState, reservationId: st.reservationId, detail: { meter: t.meter, usage, baseline: Math.round(baseline * 1000) / 1000, pct: c.spikePct }, dedupeKey: `util:${pid}:${r.id}:${t.meter}:${bdIso}` })) raised++;
      }
      // 3. Phòng trống đã sạch / đã kiểm bị chuyển bẩn trong ngày (không ngay sau khi vừa dọn: lệch ít nhất 60 phút)
      const ids = vacant.map((r) => r.id);
      const from = new Date(`${bdIso}T00:00:00+07:00`);
      const to = new Date(from.getTime() + 24 * 3600_000);
      const logs = await this.prisma.auditLog.findMany({ where: { action: 'room.hk_status', entity: 'room', entityId: { in: ids }, at: { gte: new Date(from.getTime() - 24 * 3600_000), lt: to } }, orderBy: { at: 'asc' }, select: { entityId: true, at: true, before: true, after: true } });
      const lastClean = new Map<string, Date>();
      for (const l of logs) {
        const b = (l.before as { hkStatus?: string } | null)?.hkStatus;
        const a = (l.after as { hkStatus?: string; revert?: boolean } | null) ?? {};
        if (a.hkStatus === HousekeepingStatus.CLEAN || a.hkStatus === HousekeepingStatus.INSPECTED) { lastClean.set(l.entityId!, l.at); continue; }
        if (l.at < from || a.hkStatus !== HousekeepingStatus.DIRTY || a.revert || (b !== HousekeepingStatus.CLEAN && b !== HousekeepingStatus.INSPECTED)) continue;
        const since = lastClean.get(l.entityId!);
        if (since && l.at.getTime() - since.getTime() < 60 * 60_000) continue;
        const r = vacant.find((x) => x.id === l.entityId)!;
        const st = await this.roomStateAt(r.id, l.at);
        if (st.inHouse) continue;
        if (await this.raise({ propertyId: pid, roomId: r.id, roomNumber: r.number, kind: 'HK_DIRTY_VACANT', occurredAt: l.at, businessDate: bdIso, pmsState: st.pmsState, reservationId: st.reservationId, detail: { from: b }, dedupeKey: `dirty:${r.id}:${l.at.getTime()}` })) raised++;
      }
    }
    return { raised };
  }

  /**
   * Ghi một dấu hiệu (bỏ qua nếu trùng). Mức độ tính theo mọi dấu hiệu đang mở của phòng trong cùng ngày kinh doanh:
   * thành CRITICAL thì tạo (hoặc dùng lại) cảnh báo bảo mật CRITICAL_UNBILLED_OCCUPANCY và gắn vào các dấu hiệu đó.
   */
  async raise(s: NewSignal): Promise<string | null> {
    if (await this.prisma.occupancySignal.findUnique({ where: { dedupeKey: s.dedupeKey }, select: { id: true } })) return null;
    const open = await this.prisma.occupancySignal.findMany({ where: { roomId: s.roomId, businessDate: toDbDate(s.businessDate), status: OccupancySignalStatus.OPEN }, select: { id: true, kind: true, securityAlertId: true } });
    const severity = roomSeverity([...open.map((o) => o.kind as OccupancySignalKindCode), s.kind]) ?? 'MEDIUM';
    const own = roomSeverity([s.kind]) ?? 'MEDIUM';
    let alertId: string | null = null;
    if (severity === 'CRITICAL') {
      const key = `unbilled:${s.propertyId}:${s.roomId}:${s.businessDate}`;
      const kinds = [...new Set([...open.map((o) => o.kind as OccupancySignalKindCode), s.kind])];
      const title = `Phòng ${s.roomNumber}: ${PMS_STATE_LABEL[s.pmsState] ?? s.pmsState} trên PMS nhưng có dấu hiệu có người ở (${kinds.map((k) => OCCUPANCY_SIGNAL_LABEL[k].toLowerCase()).join('; ')})`;
      const existing = await this.prisma.securityAlert.findUnique({ where: { dedupeKey: key }, select: { id: true } });
      alertId = existing?.id ?? (await this.prisma.securityAlert.create({ data: { kind: 'CRITICAL_UNBILLED_OCCUPANCY', severity: 'CRITICAL', propertyId: s.propertyId, title, detail: { room: s.roomNumber, businessDate: s.businessDate, kinds, pmsState: s.pmsState } as Prisma.InputJsonValue, dedupeKey: key } }).catch(async () => this.prisma.securityAlert.findUniqueOrThrow({ where: { dedupeKey: key }, select: { id: true } }))).id;
      if (!existing) this.notify(s.propertyId, { kind: 'CRITICAL_UNBILLED_OCCUPANCY', severity: 'CRITICAL', title, room: s.roomNumber, businessDate: s.businessDate });
      const ids = open.filter((o) => !o.securityAlertId).map((o) => o.id);
      if (ids.length) await this.prisma.occupancySignal.updateMany({ where: { id: { in: ids } }, data: { securityAlertId: alertId } });
    }
    try {
      const row = await this.prisma.occupancySignal.create({
        data: { propertyId: s.propertyId, roomId: s.roomId, roomNumber: s.roomNumber, kind: s.kind as OccupancySignalKind, severity: own === 'CRITICAL' ? 'CRITICAL' : severity === 'CRITICAL' ? 'HIGH' : 'MEDIUM', occurredAt: s.occurredAt, businessDate: toDbDate(s.businessDate), pmsState: s.pmsState, reservationId: s.reservationId ?? null, detail: s.detail as Prisma.InputJsonValue, dedupeKey: s.dedupeKey, securityAlertId: alertId },
      });
      this.rt?.emit([`property:${s.propertyId}`], 'integrity.signal', { room: s.roomNumber, kind: s.kind, severity: row.severity });
      return row.id;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
      throw err;
    }
  }

  private notify(pid: string, payload: Record<string, unknown>) {
    this.rt?.emit([`property:${pid}`], 'security.alert', { ...payload, propertyId: pid });
    void this.hooks?.enqueue('security.alert', cfg().webhook, { ...payload, propertyId: pid }).catch((e) => this.log.warn(`Xếp cảnh báo ở chui vào hàng đợi webhook lỗi: ${(e as Error).message}`));
  }

  async list(pid: string, q: SignalListQuery, u: AuthUser) {
    if (!hasPerm(u, 'SEC.INTEGRITY', pid)) throw new ForbiddenException('Cần quyền SEC.INTEGRITY');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: pid }, select: { businessDate: true } });
    const to = (q.to?.slice(0, 10) ?? fromDbDate(prop.businessDate)) as IsoDate;
    const from = (q.from?.slice(0, 10) ?? addDays(to, -14)) as IsoDate;
    const rows = await this.prisma.occupancySignal.findMany({
      where: { propertyId: pid, businessDate: { gte: toDbDate(from), lte: toDbDate(to) }, ...(q.open === '1' ? { status: OccupancySignalStatus.OPEN } : {}) },
      orderBy: [{ status: 'asc' }, { occurredAt: 'desc' }],
      take: 500,
    });
    const res = new Map((await this.prisma.reservation.findMany({ where: { id: { in: rows.map((r) => r.reservationId).filter((x): x is string => !!x) } }, select: { id: true, code: true } })).map((r) => [r.id, r.code]));
    const events = await this.prisma.lockAccessEvent.count({ where: { propertyId: pid, occurredAt: { gte: new Date(`${from}T00:00:00+07:00`) } } });
    return {
      from, to, lockEvents: events,
      rows: rows.map((r) => ({
        id: r.id, room: r.roomNumber, kind: r.kind, label: OCCUPANCY_SIGNAL_LABEL[r.kind as OccupancySignalKindCode], severity: r.severity, occurredAt: r.occurredAt.toISOString(), businessDate: fromDbDate(r.businessDate),
        pmsState: r.pmsState, pmsLabel: PMS_STATE_LABEL[r.pmsState] ?? r.pmsState, reservationId: r.reservationId, reservationCode: r.reservationId ? (res.get(r.reservationId) ?? null) : null,
        detail: r.detail, alerted: !!r.securityAlertId, status: r.status, clearedBy: r.clearedBy, clearedAt: r.clearedAt?.toISOString() ?? null, clearNote: r.clearNote,
      })),
    };
  }

  /** Giải trình một dấu hiệu (ví dụ: kỹ thuật vào sửa điều hoà, có phiếu công việc). Người giải trình khác người báo. */
  async clear(id: string, dto: ClearSignalDto, u: AuthUser) {
    const s = await this.prisma.occupancySignal.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không có dấu hiệu');
    if (!hasPerm(u, 'SEC.INTEGRITY', s.propertyId)) throw new ForbiddenException('Cần quyền SEC.INTEGRITY');
    if (s.status !== OccupancySignalStatus.OPEN) throw new ConflictException('Dấu hiệu đã giải trình');
    if ((s.detail as { reportedBy?: string } | null)?.reportedBy === u.username) throw new ForbiddenException('Người báo không tự giải trình dấu hiệu của mình');
    const note = dto.note.trim();
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.occupancySignal.updateMany({ where: { id, status: OccupancySignalStatus.OPEN }, data: { status: OccupancySignalStatus.CLEARED, clearedBy: u.username, clearedAt: new Date(), clearNote: note } });
      if (n.count !== 1) throw new ConflictException('Dấu hiệu đã giải trình');
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'integrity.clear', entity: 'occupancy_signal', entityId: id, before: { status: s.status }, after: { room: s.roomNumber, kind: s.kind, note } });
      // mọi dấu hiệu của cảnh báo đã giải trình thì đóng cảnh báo bảo mật
      if (s.securityAlertId) {
        const left = await tx.occupancySignal.count({ where: { securityAlertId: s.securityAlertId, status: OccupancySignalStatus.OPEN } });
        if (!left) await tx.securityAlert.updateMany({ where: { id: s.securityAlertId, ackAt: null }, data: { ackAt: new Date(), ackBy: u.username, ackNote: `Đã giải trình: ${note}`.slice(0, 500) } });
      }
    });
    return { id, status: 'CLEARED' };
  }

  /** Quét lại theo yêu cầu (quản lý) cho ngày kinh doanh vừa chốt */
  async scanNow(pid: string, u: AuthUser) {
    if (!hasPerm(u, 'SEC.INTEGRITY', pid)) throw new ForbiddenException('Cần quyền SEC.INTEGRITY');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: pid }, select: { businessDate: true } });
    const day = addDays(fromDbDate(prop.businessDate), -1);
    const r = await this.nightly(pid, day);
    await this.audit.log(this.prisma, { actor: u.username, propertyId: pid, action: 'integrity.scan', entity: 'occupancy_signal', after: { businessDate: day, raised: r.raised } });
    return { businessDate: day, ...r };
  }
}
