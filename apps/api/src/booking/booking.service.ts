import { AutomationService } from '../automation/automation.service';
import { VoiceAnnouncer } from '../announcements/voice-announcer.service';
import { publicNightlyRate } from './public-rate';
import { leCircleNote, leCircleStatus } from '../loyalty/le-circle';
import { runsBackground } from '../common/runtime-role';
import { BadRequestException, ConflictException, GoneException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ReservationStatus } from '@lc/db';
import { fromDbDate, nightsBetween, toDbDate, hasRooms } from '@lc/shared';
import { createHash, randomBytes } from 'crypto';
import { protectedRooms } from '../room-holds/allotment';
import { checkRestrictions } from '../revenue/restrictions';
import { AuditService } from '../common/audit.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { InventoryService } from '../reservations/inventory.service';
import { ReservationsService } from '../reservations/reservations.service';
import { MediaService, mediaImage } from '../media/media.service';
import { fillEmptyGuest, findGuestMatchTx } from '../guests/identity';
import { lockBlockedRoomIds } from '../smart-lock/lock-health';

const HOLD_SECONDS = () => +(process.env.ONLINE_HOLD_SECONDS ?? 600);
/** Phase 37: đặt online đã xác nhận nhưng chờ chuyển khoản VietQR chỉ giữ phòng trong N phút (mặc định 15, từ 20/12/2026) */
const PAYMENT_HOLD_MINUTES = () => {
  const v = Number(process.env.BOOKING_PAYMENT_TTL_MINUTES ?? 15);
  return Number.isFinite(v) && v >= 0 ? v : 15;
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Đặt phòng online (booking engine trên website). Khi khách chọn hạng phòng, hệ thống GIỮ một phòng cụ thể
 * 10 phút (TENTATIVE + room_nights thật trong PostgreSQL nên không thể bán trùng), và cấp một mã giữ chỗ.
 * Redis lưu mã → đặt phòng với TTL bằng thời gian giữ, giới hạn tần suất theo IP, và khoá cho tác vụ dọn hold.
 * Quá hạn mà chưa xác nhận thì tác vụ nền nhả phòng (huỷ TENTATIVE). PostgreSQL vẫn là nguồn sự thật.
 */
@Injectable()
export class BookingService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Booking');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly reservations: ReservationsService,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentsService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    @Optional() private readonly media?: MediaService,
    @Optional() private readonly voice?: VoiceAnnouncer,
    @Optional() private readonly automation?: AutomationService,
  ) {}

  /** Cơ sở lưu trú đang hoạt động (bỏ spa, nhà hàng, cơ sở đang thiết lập, tạm ngưng, đã đóng) */
  async properties() {
    const rows = await this.prisma.property.findMany({ where: { status: 'ACTIVE' }, orderBy: { id: 'asc' }, select: { id: true, name: true, kind: true } });
    const list = rows.filter((p) => hasRooms(p.kind));
    // Phase 82: chỉ ảnh đã duyệt (APPROVED) mới ra trang công khai
    const imgs = (await this.media?.approvedFor(list.map((p) => p.id))) ?? [];
    return list.map(({ id, name }) => {
      const hero = imgs.find((m) => m.propertyId === id && m.category === 'HERO');
      return { id, name, heroImage: hero ? mediaImage(hero) : null };
    });
  }

  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    const every = +(process.env.HOLD_SWEEP_INTERVAL_MS ?? 30_000);
    if (every > 0) this.timer = setInterval(() => void this.releaseExpiredBookingHolds().catch((e) => this.log.error(e)), every);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Hạng phòng còn bán được cho cả kỳ lưu trú, kèm giá. */
  async availability(propertyId: string, checkIn: string, checkOut: string) {
    const nights = nightsBetween(checkIn, checkOut);
    const inv = await this.inventory.inventory(propertyId, checkIn, checkOut);
    const held = await protectedRooms(this.prisma, propertyId, checkIn, checkOut); // allotment giữ cho đại lý
    const types = await this.prisma.roomType.findMany({ where: { propertyId, isSellable: true, isActive: true }, select: { id: true, code: true, name: true, baseRate: true, maxAdults: true, maxChildren: true } });
    // Giới hạn bán (ngừng bán, CTA/CTD, số đêm tối thiểu/tối đa) chặn hẳn trên kênh online
    const blocked = new Set<string>();
    for (const t of types) if ((await checkRestrictions(this.prisma, t.id, checkIn, checkOut)).length) blocked.add(t.id);
    const imgs = ((await this.media?.approvedFor([propertyId])) ?? []).filter((m) => m.category === 'ROOM_GALLERY' && m.roomTypeId);
    return types
      .filter((t) => !blocked.has(t.id))
      .map((t) => {
        const row = inv.find((i) => i.roomTypeId === t.id);
        const available = row ? Math.max(0, Math.min(...nights.map((n) => (row.available[n] ?? 0) - (held.get(`${t.id}|${n}`) ?? 0)))) : 0;
        return { roomTypeId: t.id, code: t.code, name: t.name, maxAdults: t.maxAdults, maxChildren: t.maxChildren, ratePerNight: publicNightlyRate(t), nights: nights.length, total: publicNightlyRate(t) * BigInt(nights.length), available, images: imgs.filter((m) => m.roomTypeId === t.id).slice(0, 8).map(mediaImage) };
      })
      .filter((t) => t.available > 0);
  }

  async hold(dto: { propertyId: string; roomTypeId: string; checkIn: string; checkOut: string; adults?: number; utmSource?: string; utmMedium?: string; utmCampaign?: string; referralCode?: string }, clientIp: string) {
    if (!(await this.redis.rateLimit(`hold:${clientIp}`, +(process.env.HOLD_RATE_LIMIT ?? 20), 60))) throw new ConflictException('Quá nhiều yêu cầu giữ phòng, vui lòng thử lại sau ít phút');
    const type = await this.prisma.roomType.findFirst({ where: { id: dto.roomTypeId, propertyId: dto.propertyId } });
    if (!type) throw new NotFoundException('Không có hạng phòng này');
    const sellable = (await this.availability(dto.propertyId, dto.checkIn, dto.checkOut)).find((t) => t.roomTypeId === dto.roomTypeId);
    if (!sellable) throw new ConflictException('Hạng phòng này đã hết cho ngày đã chọn');
    const token = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + HOLD_SECONDS() * 1000);

    const res = await this.prisma.serializable(async (tx) => {
      const roomId = await this.pickFreeRoom(tx, dto.propertyId, dto.roomTypeId, dto.checkIn, dto.checkOut);
      if (!roomId) throw new ConflictException('Hạng phòng này vừa hết cho ngày đã chọn');
      return this.reservations.createTx(
        tx,
        { propertyId: dto.propertyId, guest: { fullName: 'Khách đặt online (đang giữ chỗ)' }, checkIn: dto.checkIn, checkOut: dto.checkOut, rooms: [{ roomId }], channel: 'WEB', adults: dto.adults, utmSource: dto.utmSource, utmMedium: dto.utmMedium, utmCampaign: dto.utmCampaign, referralCode: dto.referralCode, note: `hold:${sha(token).slice(0, 16)}` },
        { actor: 'booking-engine', status: ReservationStatus.TENTATIVE, holdExpiresAt: expiresAt },
      );
    });
    // Phase 179: Redis lỗi thì vẫn giữ phòng được: mã giữ chỗ còn nằm ở ghi chú đặt phòng (hold:<băm>), tra lại trong CSDL
    await this.redis.client.set(`hold:${sha(token)}`, res.id, 'EX', HOLD_SECONDS()).catch((e) => this.log.warn(`Redis lỗi khi lưu mã giữ chỗ, dùng CSDL: ${String(e)}`));
    const rate = res.rooms[0].ratePerNight;
    const nights = nightsBetween(dto.checkIn, dto.checkOut).length;
    return { holdToken: token, expiresAt, reservationCode: res.code, roomType: type.name, nights, ratePerNight: rate, total: rate * BigInt(nights) };
  }

  /** Khoá mọi phòng của hạng (theo id) rồi chọn phòng đầu tiên trống cả kỳ, kể cả phòng liên kết (villa).
   *  Bỏ qua phòng có khoá cửa đang mất kết nối chưa xử lý (Phase 151). */
  async pickFreeRoom(tx: Tx, propertyId: string, roomTypeId: string, checkIn: string, checkOut: string) {
    const blocked = await lockBlockedRoomIds(tx, propertyId);
    const rooms = (await tx.room.findMany({ where: { propertyId, roomTypeId, isActive: true }, orderBy: { number: 'asc' }, select: { id: true } })).filter((r) => !blocked.has(r.id));
    if (!rooms.length) return null;
    const links = await this.inventory.lockRooms(tx, rooms.map((r) => r.id));
    const dates = nightsBetween(checkIn, checkOut).map(toDbDate);
    for (const r of rooms) {
      const l = links.get(r.id);
      const ids = l ? [l.id, ...l.parents, ...l.children] : [r.id];
      const busy = await tx.roomNight.findFirst({ where: { roomId: { in: ids }, night: { in: dates } }, select: { id: true } });
      if (!busy) return r.id;
    }
    return null;
  }

  private async resolve(token: string) {
    const id = await this.redis.client.get(`hold:${sha(token)}`).catch(async () => (await this.prisma.reservation.findFirst({ where: { note: `hold:${sha(token).slice(0, 16)}`, status: ReservationStatus.TENTATIVE }, select: { id: true } }))?.id ?? null);
    const res = id ? await this.prisma.reservation.findUnique({ where: { id }, include: { rooms: true, folios: true } }) : null;
    if (!res || res.status !== ReservationStatus.TENTATIVE || !res.holdExpiresAt || res.holdExpiresAt < new Date()) throw new GoneException('Hết thời gian giữ phòng, vui lòng chọn lại');
    return res;
  }

  async status(token: string) {
    const r = await this.resolve(token);
    return { reservationCode: r.code, expiresAt: r.holdExpiresAt, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut) };
  }

  /** Khách điền thông tin và xác nhận: TENTATIVE → CONFIRMED, tạo mã VietQR cho tổng tiền nếu đã cấu hình tài khoản. */
  async confirm(token: string, dto: { guest: { fullName: string; phone: string; email?: string; nationality?: string }; consent: boolean; note?: string }) {
    if (dto.consent !== true) throw new BadRequestException('Cần đồng ý chính sách xử lý dữ liệu cá nhân để đặt phòng');
    const held = await this.resolve(token);
    let leCircle: { tier: string; discountBp: number } | null = null;
    const out = await this.prisma.serializable(async (tx) => {
      await this.inventory.lockRooms(tx, held.rooms.map((r) => r.roomId));
      const r = await tx.reservation.findUniqueOrThrow({ where: { id: held.id } });
      if (r.status !== ReservationStatus.TENTATIVE || !r.holdExpiresAt || r.holdExpiresAt < new Date()) throw new GoneException('Hết thời gian giữ phòng, vui lòng chọn lại');
      // Phase 112: khách đặt lại qua web (cùng email / điện thoại và họ tên): gắn vào hồ sơ cũ, không tạo hồ sơ trùng.
      // Không ghi đè thông tin đã có của hồ sơ cũ từ biểu mẫu công khai, chỉ điền ô trống; hồ sơ tạm khi giữ phòng đánh dấu đã gộp.
      const m = await findGuestMatchTx(tx, { fullName: dto.guest.fullName, phone: dto.guest.phone, email: dto.guest.email }, { excludeId: r.guestId });
      let guestId = r.guestId;
      if (m?.auto) {
        guestId = m.guest.id;
        await tx.guest.update({ where: { id: guestId }, data: { ...fillEmptyGuest(m.guest, { phone: dto.guest.phone, email: dto.guest.email ?? null, nationality: dto.guest.nationality ?? null }), consentAt: new Date() } });
        await tx.guest.update({ where: { id: r.guestId }, data: { fullName: dto.guest.fullName, mergedIntoId: guestId, mergedAt: new Date() } });
        await this.audit.log(tx, { actor: 'booking-engine', propertyId: r.propertyId, action: 'guest.auto_match', entity: 'guest', entityId: guestId, after: { reasons: m.reasons, score: m.score, context: 'booking', reservationId: r.id } });
      } else {
        await tx.guest.update({ where: { id: r.guestId }, data: { fullName: dto.guest.fullName, phone: dto.guest.phone, email: dto.guest.email, nationality: dto.guest.nationality, consentAt: new Date() } });
      }
      // Le Circle: khách cũ (theo hồ sơ đã khớp) được ghi hạng vào đặt phòng; lễ tân áp giảm khi nhận phòng sau khi đối chiếu giấy tờ
      const circle = m?.auto ? await leCircleStatus(tx, guestId) : null;
      const circleNote = circle ? leCircleNote(circle) : null;
      const note = [dto.note?.trim() || null, circleNote].filter(Boolean).join('\n') || null;
      const upd = await tx.reservation.update({ where: { id: r.id }, data: { guestId, status: ReservationStatus.CONFIRMED, holdExpiresAt: null, note } });
      if (circle?.tier) await this.audit.log(tx, { actor: 'booking-engine', propertyId: r.propertyId, action: 'reservation.le_circle', entity: 'reservation', entityId: r.id, after: { tier: circle.tier, discountBp: circle.discountBp, stays: circle.stays, nights: circle.nights } });
      leCircle = circle?.tier ? { tier: circle.tier, discountBp: circle.discountBp } : null;
      await this.audit.log(tx, { actor: 'booking-engine', propertyId: r.propertyId, action: 'reservation.online_confirm', entity: 'reservation', entityId: r.id, before: { status: 'TENTATIVE' }, after: { status: 'CONFIRMED' } });
      return upd;
    });
    await this.redis.client.del(`hold:${sha(token)}`).catch(() => undefined);
    // loa lễ tân (nếu bật đọc tự động): có đặt phòng mới qua web
    void this.voice?.webBooking(out.id);
    this.automation?.fire('RESERVATION_CREATED', out.propertyId, out.id);
    const total = held.rooms.reduce((a, rr) => a + rr.ratePerNight * BigInt(nightsBetween(fromDbDate(held.checkIn), fromDbDate(held.checkOut)).length), 0n);
    let payment: { paymentRef: string; amount: bigint; qrPayload: string } | null = null;
    let payBy: Date | null = null;
    if (held.folios[0] && total > 0n && (await this.payments.hasAccount(held.propertyId))) {
      // Mã VietQR hết hạn cùng lúc với giữ phòng: khách không chuyển tiền cho phòng đã nhả
      const until = PAYMENT_HOLD_MINUTES() > 0 ? new Date(Date.now() + PAYMENT_HOLD_MINUTES() * 60_000) : undefined;
      const pr = await this.payments.createRequest(held.folios[0].id, total.toString(), 'booking-engine', undefined, until);
      payment = { paymentRef: pr.paymentRef, amount: pr.amount, qrPayload: pr.qrPayload };
      // Chờ thanh toán: giữ phòng có hạn; quá hạn chưa nhận đồng nào thì tự huỷ, trả phòng cho người khác đặt
      if (until) {
        payBy = until;
        await this.prisma.reservation.update({ where: { id: out.id }, data: { holdExpiresAt: payBy } });
      }
    }
    return { reservationCode: out.code, status: out.status, total, payment, payBy, leCircle };
  }

  async release(token: string) {
    const r = await this.resolve(token);
    await this.expire([r.id], 'Khách huỷ giữ chỗ');
    await this.redis.client.del(`hold:${sha(token)}`).catch(() => undefined);
    return { released: true };
  }

  /** Giữ tên cũ cho chỗ gọi cũ */
  sweep(now = new Date()) {
    return this.releaseExpiredBookingHolds(now);
  }

  /**
   * Phase 37: dọn giữ phòng online quá hạn. Chạy định kỳ (HOLD_SWEEP_INTERVAL_MS); khoá Redis để nhiều tiến trình API không cùng chạy.
   * 1. Giữ chỗ chưa điền thông tin (TENTATIVE) quá ONLINE_HOLD_SECONDS.
   * 2. Đã xác nhận online, chờ chuyển khoản (holdExpiresAt còn đặt) quá BOOKING_PAYMENT_TTL_MINUTES mà folio chưa nhận đồng nào:
   *    huỷ, huỷ mã VietQR đang chờ, trả phòng ngay. Đã nhận một phần trở lên thì giữ (webhook đã xoá hạn).
   */
  async releaseExpiredBookingHolds(now = new Date()) {
    const unlock = await this.redis.tryLock('hold-sweeper', 25_000);
    if (!unlock) return 0;
    try {
      // Phase 166: giữ phòng chờ cọc (soft hold) có bộ quét riêng, khoá theo thứ tự payment_requests → soft_holds → rooms
      const due = await this.prisma.reservation.findMany({ where: { status: ReservationStatus.TENTATIVE, holdExpiresAt: { lt: now }, softHold: { is: null } }, select: { id: true }, take: 200 });
      let n = due.length ? await this.expire(due.map((d) => d.id), 'Hết thời gian giữ phòng online') : 0;
      const unpaid = await this.prisma.reservation.findMany({
        where: { status: ReservationStatus.CONFIRMED, channel: 'WEB', holdExpiresAt: { lt: now }, folios: { none: { payments: { some: {} } } } },
        select: { id: true }, take: 200,
      });
      if (unpaid.length) n += await this.expire(unpaid.map((d) => d.id), 'Quá hạn chuyển khoản đặt phòng online', ReservationStatus.CONFIRMED);
      return n;
    } finally {
      await unlock();
    }
  }

  private async expire(ids: string[], reason: string, from: ReservationStatus = ReservationStatus.TENTATIVE) {
    let n = 0;
    for (const id of ids) {
      await this.prisma.serializable(async (tx) => {
        const r = await tx.reservation.findUnique({ where: { id }, include: { rooms: true } });
        if (!r || r.status !== from) return;
        await this.inventory.lockRooms(tx, r.rooms.map((x) => x.roomId));
        const again = await tx.reservation.findUniqueOrThrow({ where: { id } });
        if (again.status !== from || !again.holdExpiresAt) return; // vừa được xác nhận / vừa nhận tiền
        if (from === ReservationStatus.CONFIRMED) {
          if (await tx.payment.count({ where: { folio: { reservationId: id } } })) return; // tiền vừa về
          const folioIds = (await tx.folio.findMany({ where: { reservationId: id }, select: { id: true } })).map((f) => f.id);
          await tx.paymentRequest.updateMany({ where: { folioId: { in: folioIds }, status: 'PENDING' }, data: { status: 'CANCELLED' } });
        }
        const freed = await this.inventory.release(tx, r.rooms.map((x) => x.id));
        await tx.reservation.update({ where: { id }, data: { status: ReservationStatus.CANCELLED, holdExpiresAt: null, ...(from === ReservationStatus.CONFIRMED ? { cancelReason: reason, cancelledAt: new Date(), cancelledBy: 'booking-engine' } : {}) } });
        await this.audit.log(tx, { actor: 'booking-engine', propertyId: r.propertyId, action: 'reservation.hold_released', entity: 'reservation', entityId: id, after: { reason, freedNights: freed } });
        n++;
      });
    }
    return n;
  }
}
