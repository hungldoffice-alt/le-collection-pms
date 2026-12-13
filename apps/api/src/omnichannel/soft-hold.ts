import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ReservationStatus, Role } from '@lc/db';
import { fmtDate, fromDbDate, hasRooms, nightsBetween, SOFT_HOLD_STATUSES, softHoldDeposit, softHoldMinutes, type SoftHoldStatus } from '@lc/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BookingService } from '../booking/booking.service';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { InventoryService } from '../reservations/inventory.service';
import { ReservationsService } from '../reservations/reservations.service';
import { GuestInboxService } from './guest-inbox';

const STAFF = [Role.FRONT_OFFICE, Role.MANAGER, Role.SALES];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const publicBase = () => (process.env.PUBLIC_WEB_URL ?? process.env.WEB_ORIGIN?.split(',')[0] ?? 'http://localhost:3000').replace(/\/$/, '');
/** Giờ:phút theo giờ Việt Nam */
const hhmm = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(11, 16);
const vnd = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export class SoftHoldDto {
  @IsString() @MaxLength(40) propertyId!: string;
  @IsUUID() roomTypeId!: string;
  @Matches(DATE) checkIn!: string;
  @Matches(DATE) checkOut!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) adults?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10) children?: number;
  @IsOptional() @IsUUID() guestId?: string;
  @IsOptional() @IsString() @Length(2, 120) guestName?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(120) email?: string;
  @IsOptional() @Matches(/^[A-Z]{2}$/) nationality?: string;
  @IsOptional() @IsUUID() conversationId?: string;
  /** Tiền cọc (VND); bỏ trống = tiền đêm đầu (hoặc SOFT_HOLD_DEPOSIT_PCT % tổng) */
  @IsOptional() @Matches(/^\d{1,13}$/) deposit?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(3) @Matches(/^[A-Za-z0-9_-]{2,20}$/, { each: true }) promoCodes?: string[];
  /** Có cuộc trò chuyện: gửi luôn tin giữ phòng kèm liên kết mã cọc cho khách (mặc định có) */
  @IsOptional() @IsBoolean() sendToGuest?: boolean;
}
export class ReleaseHoldDto {
  @IsString() @Length(3, 300) reason!: string;
}

/**
 * Phase 166: giữ phòng mềm. Nhân viên kinh doanh / lễ tân giữ một phòng cụ thể (đặt phòng TENTATIVE có room_nights thật nên không bán trùng,
 * kể cả qua kênh OTA đọc tồn từ PMS) trong 15 phút và gửi khách mã VietQR đặt cọc. Tiền cọc về (webhook ngân hàng) thì đặt phòng tự chuyển
 * CONFIRMED (convertSoftHoldTx, cùng giao dịch ghi tiền); hết giờ chưa nhận đồng nào thì tác vụ nền nhả phòng, huỷ mã cọc.
 */
@Injectable()
export class SoftHoldService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('SoftHold');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly rt: RealtimeGateway,
    private readonly reservations: ReservationsService,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentsService,
    private readonly booking: BookingService,
    private readonly inbox: GuestInboxService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.SOFT_HOLD_SWEEP_MS ?? 30_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.sweep().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** opts.maxActive: số lượt giữ đang chờ cọc tối đa của người tạo (lễ tân AI dùng mức riêng, mặc định SOFT_HOLD_MAX_PER_USER) */
  async create(u: AuthUser, dto: SoftHoldDto, opts: { maxActive?: number } = {}) {
    if (!hasPerm(u, 'FO.SOFTHOLD', dto.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền giữ phòng 15 phút tại cơ sở này (FO.SOFTHOLD)');
    if (dto.checkOut <= dto.checkIn) throw new BadRequestException('Ngày đi phải sau ngày đến');
    const prop = await this.prisma.property.findUnique({ where: { id: dto.propertyId }, select: { id: true, kind: true, status: true, businessDate: true } });
    if (!prop || !hasRooms(prop.kind)) throw new NotFoundException('Không có cơ sở lưu trú này');
    if (prop.status !== 'ACTIVE') throw new ConflictException('Cơ sở chưa mở bán');
    if (dto.checkIn < fromDbDate(prop.businessDate)) throw new BadRequestException('Ngày đến đã qua');
    const convo = dto.conversationId ? await this.prisma.guestConversation.findUnique({ where: { id: dto.conversationId } }) : null;
    if (dto.conversationId && !convo) throw new NotFoundException('Không có cuộc trò chuyện');
    if (convo && !hasPerm(u, 'FO.INBOX', convo.propertyId)) throw new ForbiddenException('Bạn chưa có quyền hộp thư khách của cuộc trò chuyện này');
    if (convo && (await this.prisma.softHold.count({ where: { conversationId: convo.id, status: 'ACTIVE' } }))) throw new ConflictException({ statusCode: 409, code: 'SOFTHOLD_ACTIVE_EXISTS', message: 'Khách này đang có một phòng giữ chờ cọc: nhả phòng cũ hoặc chờ hết giờ trước khi giữ phòng khác' });
    const max = Math.max(1, opts.maxActive ?? +(process.env.SOFT_HOLD_MAX_PER_USER ?? 5));
    if ((await this.prisma.softHold.count({ where: { createdBy: u.username, status: 'ACTIVE' } })) >= max) throw new ConflictException({ statusCode: 409, code: 'SOFTHOLD_LIMIT', message: `Mỗi người giữ tối đa ${max} phòng chờ cọc cùng lúc` });

    const guestId = dto.guestId ?? convo?.guestId ?? undefined;
    const known = guestId ? await this.prisma.guest.findUnique({ where: { id: guestId }, select: { fullName: true, blacklisted: true, blacklistReason: true } }) : null;
    if (guestId && !known) throw new NotFoundException('Không có hồ sơ khách');
    if (known?.blacklisted) throw new ConflictException(`Khách trong danh sách không nhận: ${known.blacklistReason ?? ''}`.trim());
    const fullName = known?.fullName ?? dto.guestName?.trim() ?? convo?.displayName?.trim();
    if (!fullName) throw new BadRequestException('Nhập tên khách hoặc gắn hồ sơ khách cho cuộc trò chuyện');

    const minutes = softHoldMinutes(process.env.SOFT_HOLD_MINUTES);
    const expiresAt = new Date(Date.now() + minutes * 60_000);
    const res = await this.prisma.serializable(async (tx) => {
      const roomId = await this.booking.pickFreeRoom(tx, dto.propertyId, dto.roomTypeId, dto.checkIn, dto.checkOut);
      if (!roomId) throw new ConflictException({ statusCode: 409, code: 'SOFTHOLD_NO_ROOM', message: 'Hạng phòng này đã hết cho ngày đã chọn' });
      return this.reservations.createTx(
        tx,
        {
          propertyId: dto.propertyId, guestId, guest: { fullName, phone: dto.phone ?? convo?.phoneE164 ?? undefined, email: dto.email ?? convo?.email ?? undefined, nationality: dto.nationality },
          checkIn: dto.checkIn, checkOut: dto.checkOut, rooms: [{ roomId }], channel: 'DIRECT', adults: dto.adults, children: dto.children, promoCodes: dto.promoCodes,
          note: `Giữ phòng ${minutes} phút chờ cọc${convo ? ` (hộp thư ${convo.channel === 'ZALO' ? 'Zalo' : convo.channel === 'WHATSAPP' ? 'WhatsApp' : 'chat web'})` : ''}`,
        },
        { actor: u.username, user: u, status: ReservationStatus.TENTATIVE, holdExpiresAt: expiresAt, guestId },
      );
    });

    // tiền phòng theo từng đêm (mã giá, khuyến mãi đã áp)
    const rooms = await this.prisma.reservationRoom.findMany({ where: { reservationId: res.id }, include: { nightRates: { select: { night: true, rate: true } } } });
    const nights = nightsBetween(dto.checkIn, dto.checkOut);
    const rateOf = (rr: (typeof rooms)[number], n: string) => rr.nightRates.find((x) => fromDbDate(x.night) === n)?.rate ?? rr.ratePerNight;
    const total = rooms.reduce((a, rr) => a + nights.reduce((b, n) => b + rateOf(rr, n), 0n), 0n);
    const firstNight = rooms.reduce((a, rr) => a + rateOf(rr, nights[0]), 0n);
    const deposit = dto.deposit ? BigInt(dto.deposit) : softHoldDeposit({ firstNight, total, pct: Number(process.env.SOFT_HOLD_DEPOSIT_PCT ?? 0) });
    const fail = async (e: unknown) => {
      await this.close(res.id, 'RELEASED', u.username, 'Không tạo được mã cọc', true).catch(() => null);
      throw e;
    };
    if (total <= 0n) await fail(new BadRequestException('Phòng giá 0 không cần giữ chờ cọc: đặt phòng bình thường'));
    if (deposit < 10_000n || deposit > total) await fail(new BadRequestException(`Tiền cọc từ 10.000 ₫ đến tổng tiền phòng ${vnd(total)} ₫`));
    const folio = res.folios[0] ?? (await this.prisma.folio.findFirst({ where: { reservationId: res.id }, orderBy: { createdAt: 'asc' } }));
    if (!folio) return fail(new ConflictException('Đặt phòng chưa có folio'));
    const pr = await this.payments.createRequest(folio.id, deposit.toString(), u.username).catch(fail);

    const hold = await this.prisma.$transaction(async (tx) => {
      // mã cọc hết hạn cùng lúc với giữ phòng
      await tx.paymentRequest.update({ where: { id: pr.id }, data: { expiresAt } });
      const h = await tx.softHold.create({ data: { propertyId: dto.propertyId, reservationId: res.id, conversationId: convo?.id ?? null, paymentRequestId: pr.id, paymentRef: pr.paymentRef, deposit, total, expiresAt, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'soft_hold.create', entity: 'reservation', entityId: res.id, after: { code: res.code, deposit, total, minutes, paymentRef: pr.paymentRef, conversationId: convo?.id ?? null } });
      return h;
    });
    this.rt.emit([`property:${dto.propertyId}`], 'softhold.created', { id: hold.id, reservationCode: res.code, expiresAt });
    const payUrl = `${publicBase()}/pay/${pr.paymentRef}`;

    let sent: boolean | null = null;
    let sendError: string | null = null;
    if (convo && dto.sendToGuest !== false) {
      const type = (await this.prisma.roomType.findUnique({ where: { id: dto.roomTypeId }, select: { name: true } }))?.name ?? '';
      const text =
        convo.language === 'en'
          ? `We are holding a ${type} for you, ${fmtDate(dto.checkIn)} to ${fmtDate(dto.checkOut)}, until ${hhmm(expiresAt)} (Vietnam time). Please pay the deposit of ${vnd(deposit)} VND by VietQR here: ${payUrl}. If the deposit has not arrived by then, the room is released automatically. Booking ref ${res.code}.`
          : `Le Collection đang giữ phòng ${type} cho quý khách, từ ${fmtDate(dto.checkIn)} đến ${fmtDate(dto.checkOut)}, đến ${hhmm(expiresAt)}. Quý khách vui lòng đặt cọc ${vnd(deposit)} ₫ bằng mã VietQR tại: ${payUrl}. Quá giờ chưa nhận cọc thì phòng tự nhả. Mã đặt phòng ${res.code}.`;
      try {
        await this.inbox.sendOut(convo, text, u.username, { assign: !u.username.startsWith('ai:') });
        sent = true;
      } catch (e) {
        sent = false;
        sendError = e instanceof Error ? e.message : String(e);
      }
    }
    return { id: hold.id, reservationId: res.id, reservationCode: res.code, expiresAt, minutes, deposit, total, paymentRef: pr.paymentRef, payUrl, qrPayload: pr.qrPayload, sent, sendError };
  }

  async release(u: AuthUser, id: string, reason: string) {
    const h = await this.prisma.softHold.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Không có lượt giữ phòng');
    if (!hasPerm(u, 'FO.SOFTHOLD', h.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền giữ phòng 15 phút tại cơ sở này (FO.SOFTHOLD)');
    if (h.status !== 'ACTIVE') throw new ConflictException({ statusCode: 409, code: 'SOFTHOLD_LOCKED', message: 'Lượt giữ phòng đã kết thúc' });
    const r = await this.close(h.reservationId, 'RELEASED', u.username, reason.trim());
    return { status: r ?? 'CONVERTED' };
  }

  /**
   * Kết thúc một lượt giữ: đã có tiền thì xác nhận (CONVERTED); chưa có thì nhả phòng, huỷ đặt phòng TENTATIVE và mã cọc.
   * Khoá theo thứ tự payment_requests → soft_holds → rooms (cùng thứ tự với webhook ngân hàng) để không khoá chéo.
   */
  private async close(reservationId: string, to: 'EXPIRED' | 'RELEASED', actor: string, reason: string, force = false): Promise<SoftHoldStatus | null> {
    return this.prisma.serializable(async (tx) => {
      const folioIds = (await tx.folio.findMany({ where: { reservationId }, select: { id: true } })).map((f) => f.id);
      if (folioIds.length) await tx.$queryRaw`SELECT id FROM payment_requests WHERE folio_id = ANY(${folioIds}::uuid[]) ORDER BY id FOR UPDATE`;
      const [h] = await tx.$queryRaw<{ id: string; status: string; property_id: string }[]>`SELECT id, status, property_id FROM soft_holds WHERE reservation_id = ${reservationId}::uuid FOR UPDATE`;
      const r = await tx.reservation.findUnique({ where: { id: reservationId }, include: { rooms: true } });
      if (!r || (h && h.status !== 'ACTIVE')) return null;
      const now = new Date();
      const paid = folioIds.length ? await tx.payment.count({ where: { folioId: { in: folioIds } } }) : 0;
      if (!force && (r.status === ReservationStatus.CONFIRMED || (r.status === ReservationStatus.TENTATIVE && paid > 0))) {
        if (r.status === ReservationStatus.TENTATIVE) await tx.reservation.update({ where: { id: reservationId }, data: { status: ReservationStatus.CONFIRMED, holdExpiresAt: null } });
        if (h) await tx.softHold.update({ where: { id: h.id }, data: { status: 'CONVERTED', convertedAt: now, closedAt: now, closedBy: actor } });
        return 'CONVERTED';
      }
      if (r.status === ReservationStatus.TENTATIVE) {
        await this.inventory.lockRooms(tx, r.rooms.map((x) => x.roomId));
        const freed = await this.inventory.release(tx, r.rooms.map((x) => x.id));
        await tx.reservation.update({ where: { id: reservationId }, data: { status: ReservationStatus.CANCELLED, holdExpiresAt: null, cancelReason: reason, cancelledAt: now, cancelledBy: actor } });
        await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'reservation.hold_released', entity: 'reservation', entityId: reservationId, after: { reason, freedNights: freed, softHold: to } });
      }
      if (folioIds.length) await tx.paymentRequest.updateMany({ where: { folioId: { in: folioIds }, status: 'PENDING' }, data: { status: 'CANCELLED' } });
      if (h) await tx.softHold.update({ where: { id: h.id }, data: { status: to, closedAt: now, closedBy: actor, closeReason: reason } });
      return to;
    });
  }

  /** Nhả các lượt giữ quá giờ chưa nhận cọc (chạy mỗi SOFT_HOLD_SWEEP_MS, mặc định 30 giây) */
  async sweep(now = new Date()) {
    const unlock = await this.redis.tryLock('softhold-sweeper', 25_000);
    if (!unlock) return 0;
    try {
      const due = await this.prisma.softHold.findMany({ where: { status: 'ACTIVE', expiresAt: { lt: now } }, select: { id: true, reservationId: true, propertyId: true }, take: 100 });
      let n = 0;
      for (const d of due) {
        const r = await this.close(d.reservationId, 'EXPIRED', 'system', 'Hết giờ giữ phòng, chưa nhận cọc').catch((e) => (this.log.error(e), null));
        if (r) {
          n++;
          this.rt.emit([`property:${d.propertyId}`], r === 'CONVERTED' ? 'softhold.converted' : 'softhold.expired', { id: d.id, reservationId: d.reservationId });
        }
      }
      return n;
    } finally {
      await unlock();
    }
  }

  async list(propertyId: string, status?: string) {
    const st = SOFT_HOLD_STATUSES.includes(status as SoftHoldStatus) ? status : undefined;
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [rows, stats] = await Promise.all([
      this.prisma.softHold.findMany({
        where: { propertyId, ...(st ? { status: st } : { createdAt: { gte: since } }) },
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { reservation: { select: { code: true, status: true, checkIn: true, checkOut: true, guest: { select: { fullName: true } }, rooms: { take: 1, select: { room: { select: { number: true, roomType: { select: { name: true } } } } } } } } },
      }),
      this.prisma.softHold.groupBy({ by: ['status'], where: { propertyId, createdAt: { gte: since } }, _count: true, _sum: { deposit: true } }),
    ]);
    const count = (s: SoftHoldStatus) => stats.find((x) => x.status === s)?._count ?? 0;
    const closed = count('CONVERTED') + count('EXPIRED') + count('RELEASED');
    return {
      summary: { created: stats.reduce((a, x) => a + x._count, 0), active: count('ACTIVE'), converted: count('CONVERTED'), expired: count('EXPIRED'), released: count('RELEASED'), conversionPct: closed ? Math.round((count('CONVERTED') * 1000) / closed) / 10 : null, depositConverted: stats.find((x) => x.status === 'CONVERTED')?._sum.deposit ?? 0n },
      holds: rows.map((h) => ({
        id: h.id, status: h.status, deposit: h.deposit, total: h.total, expiresAt: h.expiresAt, paymentRef: h.paymentRef, createdBy: h.createdBy, createdAt: h.createdAt, closedAt: h.closedAt, closeReason: h.closeReason, conversationId: h.conversationId,
        reservation: { id: h.reservationId, code: h.reservation.code, status: h.reservation.status, checkIn: fromDbDate(h.reservation.checkIn), checkOut: fromDbDate(h.reservation.checkOut), guest: h.reservation.guest.fullName, room: h.reservation.rooms[0]?.room.number ?? null, roomType: h.reservation.rooms[0]?.room.roomType.name ?? null },
      })),
      minutes: softHoldMinutes(process.env.SOFT_HOLD_MINUTES),
    };
  }
}

@Controller()
export class SoftHoldController {
  constructor(private readonly svc: SoftHoldService) {}

  @Allow(STAFF, 'body:propertyId')
  @Perm('FO.SOFTHOLD')
  @Post('soft-holds')
  create(@CurrentUser() u: AuthUser, @Body() dto: SoftHoldDto) {
    return this.svc.create(u, dto);
  }

  @Allow(STAFF, 'param:propertyId')
  @Perm('FO.SOFTHOLD')
  @Get('properties/:propertyId/soft-holds')
  list(@Param('propertyId') propertyId: string, @Query('status') status?: string) {
    return this.svc.list(propertyId, status);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.SOFTHOLD')
  @Post('soft-holds/:id/release')
  release(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReleaseHoldDto) {
    return this.svc.release(u, id, dto.reason);
  }
}
