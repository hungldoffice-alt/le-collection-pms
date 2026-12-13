import { VoiceAnnouncer } from '../announcements/voice-announcer.service';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { GuestRequestStatus as S, Prisma, PropertyKind, ReservationStatus, Role } from '@lc/db';
import { CONCIERGE_PRESETS, ROOM_QR_TOKEN, STAY_PASS_TOKEN, SLA_STATE_LABEL, addDays, conciergePreset, fromDbDate, nightsBetween, slaState, toDbDate } from '@lc/shared';
import { randomBytes } from 'crypto';
import { can, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import type { FeedbackDto, GuestRequestDto } from './dto';
import { issueStayPassesTx, revokeStayPassesTx } from '../common/stay-pass';

/** Nhân viên xử lý yêu cầu của khách tại cơ sở */
export const STAFF = [Role.FRONT_OFFICE, Role.MANAGER, Role.HOUSEKEEPING, Role.FNB, Role.SPA];
const OPEN: S[] = [S.NEW, S.ACKNOWLEDGED];
const NEXT: Record<S, S[]> = { NEW: [S.ACKNOWLEDGED, S.DONE, S.CANCELLED], ACKNOWLEDGED: [S.DONE, S.CANCELLED], DONE: [], CANCELLED: [] };
/** Phase 116: QR in sẵn trong phòng chỉ dùng khi bật CONCIERGE_ROOM_QR=on; mặc định chỉ nhận QR của lượt ở */
export const roomQrEnabled = () => (process.env.CONCIERGE_ROOM_QR ?? 'off').toLowerCase() === 'on';
/** Hạn tiếp nhận yêu cầu (phút), mặc định 15; có thể đặt riêng theo loại: GUEST_REQUEST_SLA_MIN_MAINTENANCE=10 */
export function slaMinutes(kind: string) {
  const own = Number(process.env[`GUEST_REQUEST_SLA_MIN_${kind}`]);
  if (Number.isFinite(own) && own > 0) return own;
  const all = Number(process.env.GUEST_REQUEST_SLA_MIN);
  return Number.isFinite(all) && all > 0 ? all : 15;
}

/**
 * QR concierge trong phòng. Mỗi phòng có một mã bí mật in trên QR; khách quét mở /stay/<mã>.
 * Chỉ nhận yêu cầu và đánh giá khi phòng (hoặc căn nguyên căn chứa phòng) đang có khách đã nhận phòng,
 * nên QR bị chụp lại sau khi khách trả phòng không gửi được gì. Trang khách không hiện tên khách.
 */
@Injectable()
export class ConciergeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rt: RealtimeGateway,
    private readonly redis: RedisService,
    @Optional() private readonly voice?: VoiceAnnouncer,
  ) {}

  // ------------------------------------------------------------ phía khách (công khai)

  private async resolve(token: string) {
    const select = { id: true, number: true, isActive: true, propertyId: true, roomType: { select: { name: true } }, property: { select: { id: true, name: true, businessDate: true } }, parents: { select: { parentRoomId: true } } } as const;
    // Phase 116: QR của lượt ở, gắn đúng một đặt phòng đang ở và một phòng; trả phòng / đổi phòng là hết hiệu lực
    if (STAY_PASS_TOKEN.test(token)) {
      const pass = await this.prisma.stayPass.findUnique({ where: { token }, select: { id: true, revokedAt: true, roomId: true, reservation: { select: { id: true, code: true, status: true, checkIn: true, checkOut: true, rooms: { select: { roomId: true } } } }, room: { select } } });
      if (!pass || pass.revokedAt || pass.reservation.status !== ReservationStatus.CHECKED_IN || !pass.reservation.rooms.some((r) => r.roomId === pass.roomId) || !pass.room.isActive) throw new NotFoundException('Mã QR không còn hiệu lực');
      const { rooms: _rooms, status: _status, ...stay } = pass.reservation;
      return { room: pass.room, stay, passId: pass.id as string | null };
    }
    if (!ROOM_QR_TOKEN.test(token)) throw new NotFoundException('Mã QR không hợp lệ');
    if (!roomQrEnabled()) throw new NotFoundException({ statusCode: 404, code: 'ROOM_QR_DISABLED', message: 'QR in trong phòng không còn dùng: vui lòng quét QR trên phiếu nhận phòng hoặc liên hệ lễ tân' });
    const room = await this.prisma.room.findUnique({ where: { qrToken: token }, select });
    if (!room || !room.isActive) throw new NotFoundException('Mã QR không hợp lệ');
    const stay = await this.prisma.reservation.findFirst({
      where: { propertyId: room.propertyId, status: ReservationStatus.CHECKED_IN, rooms: { some: { roomId: { in: [room.id, ...room.parents.map((p) => p.parentRoomId)] } } } },
      orderBy: { checkIn: 'desc' },
      select: { id: true, code: true, checkIn: true, checkOut: true },
    });
    return { room, stay, passId: null as string | null };
  }

  async view(token: string) {
    const { room, stay } = await this.resolve(token);
    const bd = fromDbDate(room.property.businessDate);
    const [requests, feedback] = stay
      ? await Promise.all([
          this.prisma.guestRequest.findMany({ where: { reservationId: stay.id, roomId: room.id }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, kind: true, preset: true, message: true, preferredTime: true, status: true, createdAt: true, staffNote: true } }),
          this.prisma.stayFeedback.findUnique({ where: { reservationId_businessDate: { reservationId: stay.id, businessDate: toDbDate(bd) } }, select: { rating: true, comment: true } }),
        ])
      : [[], null];
    return {
      property: { id: room.property.id, name: room.property.name },
      room: { number: room.number, type: room.roomType.name },
      active: !!stay,
      stay: stay ? { checkIn: fromDbDate(stay.checkIn), checkOut: fromDbDate(stay.checkOut), nights: nightsBetween(fromDbDate(stay.checkIn), fromDbDate(stay.checkOut)).length, departsToday: fromDbDate(stay.checkOut) <= bd } : null,
      businessDate: bd,
      requests,
      feedbackToday: feedback,
      presets: CONCIERGE_PRESETS,
    };
  }

  private async throttle(token: string) {
    if (!(await this.redis.rateLimit(`concierge:${token}`, +(process.env.CONCIERGE_RATE_LIMIT ?? 12), 600))) {
      throw new HttpException('Quý khách gửi quá nhiều yêu cầu, vui lòng thử lại sau ít phút hoặc gọi lễ tân', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  async request(token: string, dto: GuestRequestDto) {
    const { room, stay, passId } = await this.resolve(token);
    if (!stay) throw new ConflictException('Phòng chưa có khách nhận phòng, vui lòng liên hệ lễ tân');
    const preset = conciergePreset(dto.preset)!;
    const message = dto.message?.trim() || null;
    if (dto.preset === 'OTHER' && !message) throw new BadRequestException('Vui lòng ghi rõ yêu cầu');
    await this.throttle(token);
    // Bấm trùng (mạng chậm, bấm hai lần): trả lại yêu cầu đang mở cùng loại trong 10 phút
    const dup = await this.prisma.guestRequest.findFirst({ where: { reservationId: stay.id, roomId: room.id, preset: dto.preset, status: S.NEW, message, createdAt: { gte: new Date(Date.now() - 600_000) } } });
    if (dup) return { ...dup, duplicate: true };
    const r = await this.prisma.guestRequest.create({
      data: { propertyId: room.propertyId, roomId: room.id, reservationId: stay.id, kind: preset.kind, preset: preset.code, message, preferredTime: dto.preferredTime ?? null, language: dto.language ?? 'vi', stayPassId: passId, slaDueAt: new Date(Date.now() + slaMinutes(preset.kind) * 60_000) },
    });
    const event = { id: r.id, kind: r.kind, preset: r.preset, label: preset.vi, room: room.number, propertyId: room.propertyId, message, preferredTime: r.preferredTime, createdAt: r.createdAt, slaDueAt: r.slaDueAt };
    this.rt.emit(await this.staffRooms(room.propertyId, r.kind), 'guest.request', event);
    void this.voice?.guestRequest({ propertyId: room.propertyId, kind: r.kind, room: room.number, label: preset.vi, preferredTime: typeof r.preferredTime === 'string' ? r.preferredTime : null });
    return r;
  }

  async feedback(token: string, dto: FeedbackDto) {
    const { room, stay } = await this.resolve(token);
    if (!stay) throw new ConflictException('Phòng chưa có khách nhận phòng');
    await this.throttle(token);
    const bd = room.property.businessDate;
    const comment = dto.comment?.trim() || null;
    const needsAttention = dto.rating < 4;
    const key = { reservationId_businessDate: { reservationId: stay.id, businessDate: bd } };
    const before = await this.prisma.stayFeedback.findUnique({ where: key });
    const f = await this.prisma.stayFeedback.upsert({
      where: key,
      create: { propertyId: room.propertyId, reservationId: stay.id, roomNumber: room.number, businessDate: bd, rating: dto.rating, comment, needsAttention },
      // Khách sửa điểm: điểm thấp mới thì mở lại cảnh báo đã xử lý
      update: { rating: dto.rating, comment, needsAttention, ...(needsAttention && before && (!before.needsAttention || before.rating !== dto.rating) ? { handledAt: null, handledBy: null, handleNote: null } : {}) },
    });
    if (needsAttention) this.rt.emit([`property:${room.propertyId}`], 'guest.alert', { id: f.id, room: room.number, rating: f.rating, comment, reservationCode: stay.code });
    return { rating: f.rating, comment: f.comment, thanks: true };
  }

  // ------------------------------------------------------------ phía nhân viên

  /** Kênh realtime nhận yêu cầu: cơ sở của phòng; yêu cầu spa báo thêm cho cơ sở spa */
  private async staffRooms(propertyId: string, kind: string) {
    const rooms = [`property:${propertyId}`];
    if (kind === 'SPA') for (const p of await this.spaProperties()) rooms.push(`property:${p}`);
    return [...new Set(rooms)];
  }

  private async spaProperties() {
    return (await this.prisma.property.findMany({ where: { kind: PropertyKind.SPA }, select: { id: true } })).map((p) => p.id);
  }

  /** Bảng yêu cầu: cơ sở spa thấy mọi yêu cầu đặt spa của toàn chuỗi */
  async list(propertyId: string, status: 'open' | 'all' = 'open', date?: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { kind: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const where: Prisma.GuestRequestWhereInput = prop.kind === PropertyKind.SPA ? { kind: 'SPA' } : { propertyId };
    if (status === 'open') where.status = { in: OPEN };
    if (date) where.createdAt = { gte: new Date(`${date}T00:00:00+07:00`), lt: new Date(`${addDays(date, 1)}T00:00:00+07:00`) };
    const rows = await this.prisma.guestRequest.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }],
      take: 200,
      include: { room: { select: { number: true } }, reservation: { select: { code: true, guest: { select: { fullName: true } } } } },
    });
    const now = Date.now();
    const items = rows.map((r) => ({
      id: r.id, propertyId: r.propertyId, kind: r.kind, preset: r.preset, label: conciergePreset(r.preset ?? '')?.vi ?? r.preset, message: r.message, preferredTime: r.preferredTime, language: r.language,
      status: r.status, staffNote: r.staffNote, room: r.room.number, reservationCode: r.reservation.code, guest: r.reservation.guest.fullName,
      createdAt: r.createdAt, minutesOpen: OPEN.includes(r.status) ? Math.floor((now - r.createdAt.getTime()) / 60_000) : null,
      acknowledgedBy: r.acknowledgedBy, doneBy: r.doneBy, doneAt: r.doneAt,
      slaDueAt: r.slaDueAt, escalatedAt: r.escalatedAt, sla: slaState({ slaDueAt: r.slaDueAt.getTime(), acknowledgedAt: r.acknowledgedAt?.getTime() ?? (r.status === S.CANCELLED ? r.slaDueAt.getTime() : null) }, now),
    }));
    const byKind: Record<string, number> = {};
    for (const r of items) if (OPEN.includes(r.status)) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
    return { propertyId, summary: { open: items.filter((r) => OPEN.includes(r.status)).length, new: items.filter((r) => r.status === S.NEW).length, overdue: items.filter((r) => r.sla === 'OVERDUE').length, byKind }, items };
  }

  async setStatus(id: string, status: S, user: AuthUser, note?: string) {
    const r = await this.prisma.guestRequest.findUnique({ where: { id }, include: { room: { select: { qrToken: true, number: true } }, stayPass: { select: { token: true } } } });
    if (!r) throw new NotFoundException('Không có yêu cầu');
    const spaStaff = r.kind === 'SPA' && (await this.spaProperties()).some((p) => can(user, [Role.SPA, Role.MANAGER], p));
    if (!can(user, STAFF, r.propertyId) && !spaStaff) throw new ForbiddenException(`Bạn không có quyền xử lý yêu cầu tại ${r.propertyId}`);
    if (!NEXT[r.status].includes(status)) throw new ConflictException(`Yêu cầu đang ${r.status}, không chuyển sang ${status} được`);
    const now = new Date();
    const out = await this.prisma.$transaction(async (tx) => {
      // Khoá lạc quan: hai nhân viên bấm cùng lúc thì một người nhận 409
      const n = await tx.guestRequest.updateMany({
        where: { id, status: r.status },
        data: {
          status,
          staffNote: note?.trim() || r.staffNote,
          ...(status === S.ACKNOWLEDGED || (status === S.DONE && !r.acknowledgedAt) ? { acknowledgedAt: r.acknowledgedAt ?? now, acknowledgedBy: r.acknowledgedBy ?? user.username } : {}),
          ...(status === S.DONE || status === S.CANCELLED ? { doneAt: now, doneBy: user.username } : {}),
        },
      });
      if (n.count === 0) throw new ConflictException('Yêu cầu vừa được người khác cập nhật, tải lại để xem');
      await this.audit.log(tx, { actor: user.username, propertyId: r.propertyId, action: 'guest_request.status', entity: 'guest_request', entityId: id, before: { status: r.status }, after: { status, note } });
      return tx.guestRequest.findUniqueOrThrow({ where: { id } });
    });
    const payload = { id, status, staffNote: out.staffNote, by: user.fullName };
    this.rt.emit([...(await this.staffRooms(r.propertyId, r.kind)), r.stayPass ? `stay:${r.stayPass.token}` : `stay:${r.room.qrToken}`], 'guest.request.updated', payload);
    return out;
  }

  async feedbackList(propertyId: string, from: string, to: string, attentionOnly: boolean) {
    if (from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const rows = await this.prisma.stayFeedback.findMany({
      where: { propertyId, businessDate: { gte: toDbDate(from), lte: toDbDate(to) }, ...(attentionOnly ? { needsAttention: true, handledAt: null } : {}) },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
      include: { reservation: { select: { code: true, guest: { select: { fullName: true } } } } },
      take: 300,
    });
    const all = attentionOnly ? await this.prisma.stayFeedback.findMany({ where: { propertyId, businessDate: { gte: toDbDate(from), lte: toDbDate(to) } }, select: { rating: true } }) : rows;
    const avg = all.length ? Math.round((all.reduce((a, r) => a + r.rating, 0) / all.length) * 10) / 10 : null;
    return {
      propertyId, from, to,
      summary: { responses: all.length, average: avg, low: all.filter((r) => r.rating < 4).length, unhandled: rows.filter((r) => r.needsAttention && !r.handledAt).length },
      items: rows.map((r) => ({ id: r.id, businessDate: fromDbDate(r.businessDate), room: r.roomNumber, rating: r.rating, comment: r.comment, needsAttention: r.needsAttention, handledAt: r.handledAt, handledBy: r.handledBy, handleNote: r.handleNote, reservationCode: r.reservation.code, guest: r.reservation.guest.fullName, updatedAt: r.updatedAt })),
    };
  }

  async handleFeedback(id: string, note: string, user: AuthUser) {
    const f = await this.prisma.stayFeedback.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('Không có đánh giá');
    if (!f.needsAttention) throw new ConflictException('Đánh giá này không cần xử lý');
    if (f.handledAt) throw new ConflictException('Đánh giá đã được xử lý');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.stayFeedback.update({ where: { id }, data: { handledAt: new Date(), handledBy: user.username, handleNote: note.trim() } });
      await this.audit.log(tx, { actor: user.username, propertyId: f.propertyId, action: 'stay_feedback.handle', entity: 'stay_feedback', entityId: id, after: { note } });
      return out;
    });
  }

  // ------------------------------------------------------------ Phase 116: QR lượt ở, báo cáo hạn tiếp nhận

  /** QR còn hiệu lực của đặt phòng (để in phiếu, gửi khách); chỉ lễ tân / quản lý */
  async stayPasses(reservationId: string) {
    const res = await this.prisma.reservation.findUnique({ where: { id: reservationId }, select: { id: true, code: true, status: true, propertyId: true } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    const passes = await this.prisma.stayPass.findMany({ where: { reservationId }, orderBy: { issuedAt: 'desc' }, include: { room: { select: { number: true } } } });
    return { reservation: res, passes: passes.map((p) => ({ id: p.id, room: p.room.number, token: p.revokedAt ? null : p.token, path: p.revokedAt ? null : `/stay/${p.token}`, issuedAt: p.issuedAt, revokedAt: p.revokedAt, revokeReason: p.revokeReason })) };
  }

  /** Cấp lại (khách làm mất phiếu, QR bị chụp lại): QR cũ hết hiệu lực ngay, trang khách đang mở bị ngắt */
  async reissueStayPasses(reservationId: string, user: AuthUser) {
    const res = await this.prisma.reservation.findUnique({ where: { id: reservationId }, select: { status: true, propertyId: true } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    if (res.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ cấp QR cho khách đang ở');
    const revoked = await this.prisma.$transaction(async (tx) => {
      const tokens = await revokeStayPassesTx(tx, reservationId, user.username, 'reissue', this.audit);
      await issueStayPassesTx(tx, reservationId, user.username, this.audit);
      return tokens;
    });
    for (const t of revoked) this.rt.emit([`stay:${t}`], 'stay.revoked', { at: new Date() });
    return this.stayPasses(reservationId);
  }

  /** Tỷ lệ tiếp nhận đúng hạn theo loại yêu cầu trong khoảng ngày (giờ Việt Nam) */
  async slaReport(propertyId: string, from: string, to: string) {
    if (from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const rows = await this.prisma.guestRequest.findMany({
      where: { propertyId, createdAt: { gte: new Date(`${from}T00:00:00+07:00`), lt: new Date(`${addDays(to, 1)}T00:00:00+07:00`) } },
      select: { kind: true, status: true, createdAt: true, slaDueAt: true, acknowledgedAt: true, escalatedAt: true },
    });
    const now = Date.now();
    const byKind = new Map<string, { kind: string; total: number; met: number; missed: number; open: number; overdue: number; escalated: number; ackMinutes: number[] }>();
    for (const r of rows) {
      const k = byKind.get(r.kind) ?? { kind: r.kind, total: 0, met: 0, missed: 0, open: 0, overdue: 0, escalated: 0, ackMinutes: [] };
      if (r.status === S.CANCELLED && !r.acknowledgedAt) { byKind.set(r.kind, k); continue; }
      k.total++;
      const st = slaState({ slaDueAt: r.slaDueAt.getTime(), acknowledgedAt: r.acknowledgedAt?.getTime() ?? null }, now);
      if (st === 'MET') k.met++;
      else if (st === 'MISSED') k.missed++;
      else if (st === 'OVERDUE') k.overdue++;
      else k.open++;
      if (r.escalatedAt) k.escalated++;
      if (r.acknowledgedAt) k.ackMinutes.push((r.acknowledgedAt.getTime() - r.createdAt.getTime()) / 60_000);
      byKind.set(r.kind, k);
    }
    const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10) / 10; };
    const kinds = [...byKind.values()].map(({ ackMinutes, ...k }) => ({ ...k, slaMinutes: slaMinutes(k.kind), metPct: k.met + k.missed + k.overdue > 0 ? Math.round((k.met / (k.met + k.missed + k.overdue)) * 1000) / 10 : null, medianAckMinutes: median(ackMinutes) }));
    const t = kinds.reduce((a, k) => ({ total: a.total + k.total, met: a.met + k.met, missed: a.missed + k.missed, overdue: a.overdue + k.overdue, escalated: a.escalated + k.escalated }), { total: 0, met: 0, missed: 0, overdue: 0, escalated: 0 });
    return { propertyId, from, to, labels: SLA_STATE_LABEL, totals: { ...t, metPct: t.met + t.missed + t.overdue > 0 ? Math.round((t.met / (t.met + t.missed + t.overdue)) * 1000) / 10 : null }, kinds };
  }

  /** Danh sách mã QR để in, theo số phòng */
  async qrSheet(propertyId: string) {
    const rooms = await this.prisma.room.findMany({ where: { propertyId, isActive: true }, orderBy: { number: 'asc' }, select: { id: true, number: true, kind: true, qrToken: true, roomType: { select: { name: true } } } });
    return rooms.map((r) => ({ id: r.id, number: r.number, kind: r.kind, roomType: r.roomType.name, qrToken: r.qrToken, path: `/stay/${r.qrToken}` }));
  }

  /** Đổi mã QR khi tờ QR bị lộ (khách cũ chụp lại): mã cũ hết hiệu lực ngay */
  async rotate(roomId: string, user: AuthUser) {
    const token = randomBytes(10).toString('hex');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.room.update({ where: { id: roomId }, data: { qrToken: token }, select: { id: true, number: true, propertyId: true, qrToken: true } });
      await this.audit.log(tx, { actor: user.username, propertyId: r.propertyId, action: 'room.qr_rotate', entity: 'room', entityId: roomId });
      return { ...r, path: `/stay/${r.qrToken}` };
    });
  }
}
