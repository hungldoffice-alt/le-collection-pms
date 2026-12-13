import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { MessageKind, ReservationStatus, Role } from '@lc/db';
import { addDays, classifyChannel, commissionOf, fromDbDate, hasRooms, nightsBetween, pct1, toDbDate, WINBACK_CATCHUP_DAYS, WINBACK_CODE_ALPHABET, WINBACK_DAYS, WINBACK_STATUSES, WINBACK_WINDOWS, winbackValidUntil, winbackWindowFor, type IsoDate, type WinbackWindow } from '@lc/shared';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { randomInt } from 'crypto';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { MessagingService } from '../messaging/messaging.service';
import { PrismaService, isUniqueViolation } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

const VIEW = [Role.MANAGER, Role.SALES, Role.FRONT_OFFICE];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KIND: Record<WinbackWindow, MessageKind> = { D90: MessageKind.WINBACK_90, D180: MessageKind.WINBACK_180 };
const LIVE: ReservationStatus[] = [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];
const otaBpDefault = () => Math.max(0, Math.min(5000, +(process.env.WINBACK_OTA_COMMISSION_BP ?? 1800)));

export class WinbackSettingDto {
  @IsBoolean() enabled!: boolean;
  @IsOptional() @IsUUID() promotionId?: string | null;
  @Type(() => Number) @IsInt() @Min(30) @Max(365) validDays!: number;
}

const newCode = () => 'WB' + Array.from({ length: 6 }, () => WINBACK_CODE_ALPHABET[randomInt(WINBACK_CODE_ALPHABET.length)]).join('');

/** Tiền phòng của một đặt phòng: giá từng đêm (đã áp mã giá, khuyến mãi), không có thì giá đặt × số đêm */
async function roomRevenue(db: PrismaService, reservationIds: string[]) {
  if (!reservationIds.length) return new Map<string, bigint>();
  const rows = await db.reservationRoom.findMany({ where: { reservationId: { in: reservationIds } }, select: { reservationId: true, ratePerNight: true, nightRates: { select: { rate: true } }, reservation: { select: { checkIn: true, checkOut: true } } } });
  const out = new Map<string, bigint>();
  for (const r of rows) {
    const n = nightsBetween(fromDbDate(r.reservation.checkIn), fromDbDate(r.reservation.checkOut)).length;
    const v = r.nightRates.length ? r.nightRates.reduce((a, x) => a + x.rate, 0n) : r.ratePerNight * BigInt(n);
    out.set(r.reservationId, (out.get(r.reservationId) ?? 0n) + v);
  }
  return out;
}

/**
 * Phase 168: mời khách cũ quay lại đặt trực tiếp. Mỗi ngày, cơ sở đã bật chương trình phát mã cá nhân cho khách có lần trả phòng gần nhất
 * cách đây 90 hoặc 180 ngày (gửi bù trong 7 ngày nếu lỡ mốc), chưa quay lại, chưa có đặt phòng sắp tới, đã đồng ý nhận tin và không nhắn ngừng.
 * Tin WINBACK_90 / WINBACK_180 đi qua hộp thư đi sẵn có (ZNS / WhatsApp / email, giờ gửi 8–21h). Mã chỉ dùng cho kênh trực tiếp,
 * nên doanh thu khách quay lại không mất hoa hồng OTA; báo cáo đo tỉ lệ đổi mã và tỉ lệ khách cũ đặt lại trực tiếp so với qua OTA.
 */
@Injectable()
export class WinbackService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Winback');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly messaging: MessagingService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.WINBACK_INTERVAL_MS ?? 6 * 3_600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.runAll().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runAll() {
    const unlock = await this.redis.tryLock('winback', 10 * 60_000);
    if (!unlock) return { busy: true };
    try {
      const settings = await this.prisma.winbackSetting.findMany({ where: { enabled: true } });
      let issued = 0;
      for (const s of settings) issued += (await this.run(s.propertyId, 'system')).issued;
      const expired = await this.expire();
      return { issued, expired };
    } finally {
      await unlock();
    }
  }

  /** Mã ISSUED quá hạn dùng thì hết hạn (theo ngày kinh doanh của cơ sở phát mã) */
  async expire() {
    const props = await this.prisma.property.findMany({ select: { id: true, businessDate: true } });
    let n = 0;
    for (const p of props) n += (await this.prisma.winbackOffer.updateMany({ where: { propertyId: p.id, status: 'ISSUED', validUntil: { lt: p.businessDate } }, data: { status: 'EXPIRED' } })).count;
    return n;
  }

  /** Phát mã và xếp tin cho một cơ sở (chạy lại không phát trùng: UNIQUE khách + mốc + lần ở) */
  async run(propertyId: string, actor: string) {
    const s = await this.prisma.winbackSetting.findUnique({ where: { propertyId }, include: { promotion: true, property: { select: { businessDate: true, kind: true } } } });
    if (!s?.enabled || !s.promotion || !s.promotion.isActive || s.promotion.archivedAt || !hasRooms(s.property.kind)) return { issued: 0, queued: 0, skipped: 0 };
    const bd = fromDbDate(s.property.businessDate);
    const from = addDays(bd, -(WINBACK_DAYS.D180 + WINBACK_CATCHUP_DAYS - 1));
    const to = addDays(bd, -WINBACK_DAYS.D90);
    const anchors = await this.prisma.reservation.findMany({
      where: { propertyId, status: ReservationStatus.CHECKED_OUT, houseUse: false, checkOut: { gte: toDbDate(from), lte: toDbDate(to) } },
      include: { guest: true },
      orderBy: { checkOut: 'desc' },
      take: 2000,
    });
    let issued = 0;
    let queued = 0;
    let skipped = 0;
    const seen = new Set<string>();
    for (const r of anchors) {
      const g = r.guest;
      if (seen.has(g.id)) continue; // mỗi khách chỉ xét lần trả phòng gần nhất
      seen.add(g.id);
      const window = winbackWindowFor(fromDbDate(r.checkOut), bd);
      if (!window) continue;
      if (g.mergedIntoId || g.anonymizedAt || g.blacklisted || !g.consentAt || g.marketingOptOutAt) continue;
      // đã quay lại / đang có đặt phòng sau lần ở này (bất kỳ cơ sở nào trong chuỗi): không mời
      const later = await this.prisma.reservation.count({ where: { guestId: g.id, id: { not: r.id }, status: { in: LIVE }, checkOut: { gt: r.checkOut } } });
      if (later) continue;
      if (await this.prisma.winbackOffer.findUnique({ where: { guestId_window_anchorReservationId: { guestId: g.id, window, anchorReservationId: r.id } }, select: { id: true } })) continue;
      let offer: { code: string } | null = null;
      for (let i = 0; i < 5 && !offer; i++) {
        try {
          offer = await this.prisma.$transaction(async (tx) => {
            const o = await tx.winbackOffer.create({ data: { propertyId, guestId: g.id, anchorReservationId: r.id, window, code: newCode(), promotionId: s.promotion!.id, validUntil: toDbDate(winbackValidUntil(bd, s.validDays)) } });
            await this.audit.log(tx, { actor, propertyId, action: 'winback.issue', entity: 'guest', entityId: g.id, after: { code: o.code, window, anchor: r.code } });
            return o;
          });
        } catch (e) {
          if (!isUniqueViolation(e)) throw e;
          // trùng mã thì sinh lại; trùng khách + mốc (chạy song song) thì thôi
          if (await this.prisma.winbackOffer.findUnique({ where: { guestId_window_anchorReservationId: { guestId: g.id, window, anchorReservationId: r.id } }, select: { id: true } })) break;
        }
      }
      if (!offer) continue;
      issued++;
      const q = await this.messaging.queue({ ...r, guest: g }, KIND[window], offer.code);
      queued += q.queued;
      skipped += q.skipped;
    }
    return { issued, queued, skipped };
  }

  async getSetting(propertyId: string) {
    const [s, promos] = await Promise.all([
      this.prisma.winbackSetting.findUnique({ where: { propertyId } }),
      this.prisma.ratePromotion.findMany({ where: { propertyId, isActive: true, archivedAt: null }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, kind: true, valueBp: true, amount: true, redemptionRule: true } }),
    ]);
    return { setting: s ?? { propertyId, enabled: false, promotionId: null, validDays: 60, updatedBy: null, updatedAt: null }, promotions: promos };
  }

  async saveSetting(propertyId: string, dto: WinbackSettingDto, u: AuthUser) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { kind: true } });
    if (!prop || !hasRooms(prop.kind)) throw new NotFoundException('Không có cơ sở lưu trú');
    if (dto.enabled && !dto.promotionId) throw new BadRequestException('Chọn mã khuyến mãi áp cho khách quay lại');
    if (dto.promotionId) {
      const p = await this.prisma.ratePromotion.findUnique({ where: { id: dto.promotionId } });
      if (!p || p.propertyId !== propertyId) throw new BadRequestException('Mã khuyến mãi không thuộc cơ sở này');
      if (!p.isActive || p.archivedAt) throw new BadRequestException('Mã khuyến mãi đã ngừng');
    }
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.winbackSetting.findUnique({ where: { propertyId } });
      const data = { enabled: dto.enabled, promotionId: dto.promotionId ?? null, validDays: dto.validDays, updatedBy: u.username };
      const r = await tx.winbackSetting.upsert({ where: { propertyId }, create: { propertyId, ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'winback.setting', entity: 'winback_setting', entityId: propertyId, before, after: data });
      return r;
    });
  }

  async offers(propertyId: string, status?: string) {
    const st = (WINBACK_STATUSES as readonly string[]).includes(status ?? '') ? status : undefined;
    const rows = await this.prisma.winbackOffer.findMany({
      where: { propertyId, ...(st ? { status: st } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: { guest: { select: { fullName: true, marketingOptOutAt: true } }, promotion: { select: { code: true, name: true } } },
    });
    const resIds = rows.flatMap((o) => (o.redeemedReservationId ? [o.redeemedReservationId] : []));
    const res = resIds.length ? await this.prisma.reservation.findMany({ where: { id: { in: resIds } }, select: { id: true, code: true, status: true, checkIn: true } }) : [];
    return rows.map((o) => {
      const r = res.find((x) => x.id === o.redeemedReservationId);
      return { id: o.id, code: o.code, window: o.window, status: o.status, guest: o.guest.fullName, optOut: !!o.guest.marketingOptOutAt, promotion: o.promotion, validUntil: fromDbDate(o.validUntil), createdAt: o.createdAt, redeemedAt: o.redeemedAt, redeemedChannel: o.redeemedChannel, reservation: r ? { code: r.code, status: r.status, checkIn: fromDbDate(r.checkIn) } : null };
    });
  }

  /** Đặt phòng dùng mã bị huỷ / không đến: mở lại mã cho khách dùng tiếp (nếu còn hạn) */
  async reopen(id: string, u: AuthUser) {
    const o = await this.prisma.winbackOffer.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không có mã');
    if (o.status !== 'REDEEMED' || !o.redeemedReservationId) throw new ConflictException('Chỉ mở lại mã đã dùng');
    const r = await this.prisma.reservation.findUnique({ where: { id: o.redeemedReservationId }, select: { status: true, code: true } });
    if (r && r.status !== ReservationStatus.CANCELLED && r.status !== ReservationStatus.NO_SHOW) throw new ConflictException(`Đặt phòng ${r.code} dùng mã vẫn còn hiệu lực`);
    const p = await this.prisma.property.findUniqueOrThrow({ where: { id: o.propertyId }, select: { businessDate: true } });
    const expired = o.validUntil < p.businessDate;
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.winbackOffer.update({ where: { id }, data: { status: expired ? 'EXPIRED' : 'ISSUED', redeemedReservationId: null, redeemedPropertyId: null, redeemedAt: null, redeemedChannel: null } });
      await this.audit.log(tx, { actor: u.username, propertyId: o.propertyId, action: 'winback.reopen', entity: 'winback_offer', entityId: id, after: { code: o.code, reservation: r?.code ?? null, status: out.status } });
      return out;
    });
  }

  /**
   * Báo cáo trong khoảng ngày: mã phát / dùng theo mốc, doanh thu phòng và hoa hồng OTA tránh được của đặt phòng dùng mã;
   * khách cũ (đã từng trả phòng trong chuỗi) đặt lại ở cơ sở: trực tiếp hay qua OTA, hoa hồng đã trả cho OTA trên khách của mình.
   */
  async report(propertyId: string, from: string, to: string) {
    if (!DATE.test(from) || !DATE.test(to) || to < from) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const range = { gte: new Date(`${from}T00:00:00+07:00`), lt: new Date(`${addDays(to as IsoDate, 1)}T00:00:00+07:00`) };
    const sources = await this.prisma.bookingSource.findMany({ where: { propertyId }, select: { name: true, kind: true, commissionBp: true } });
    const otaBps = sources.filter((s) => s.kind === 'OTA' && s.commissionBp !== null).map((s) => s.commissionBp!);
    const avgOtaBp = otaBps.length ? Math.round(otaBps.reduce((a, b) => a + b, 0) / otaBps.length) : otaBpDefault();

    const offers = await this.prisma.winbackOffer.findMany({ where: { propertyId, createdAt: range }, select: { window: true, status: true, redeemedReservationId: true } });
    const redeemedIds = offers.flatMap((o) => (o.status === 'REDEEMED' && o.redeemedReservationId ? [o.redeemedReservationId] : []));
    const live = redeemedIds.length ? await this.prisma.reservation.findMany({ where: { id: { in: redeemedIds }, status: { notIn: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] } }, select: { id: true } }) : [];
    const liveSet = new Set(live.map((x) => x.id));
    const rev = await roomRevenue(this.prisma, [...liveSet]);
    const byWindow = WINBACK_WINDOWS.map((w) => {
      const os = offers.filter((o) => o.window === w);
      const used = os.filter((o) => o.redeemedReservationId && liveSet.has(o.redeemedReservationId));
      const revenue = used.reduce((a, o) => a + (rev.get(o.redeemedReservationId!) ?? 0n), 0n);
      return { window: w, issued: os.length, redeemed: used.length, conversionPct: pct1(used.length, os.length), revenue, commissionAvoided: commissionOf(revenue, avgOtaBp) };
    });

    // khách cũ đặt lại trong khoảng ngày ở cơ sở này
    const created = await this.prisma.reservation.findMany({
      where: { propertyId, createdAt: range, houseUse: false, status: { notIn: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] } },
      select: { id: true, guestId: true, channel: true, segment: true, createdAt: true, agent: { select: { kind: true, name: true } } },
      take: 5000,
    });
    const prior = created.length
      ? await this.prisma.reservation.findMany({ where: { guestId: { in: [...new Set(created.map((r) => r.guestId))] }, status: ReservationStatus.CHECKED_OUT }, select: { guestId: true, checkOut: true } })
      : [];
    const repeat = created.filter((r) => prior.some((p) => p.guestId === r.guestId && p.checkOut < r.createdAt));
    const repRev = await roomRevenue(this.prisma, repeat.map((r) => r.id));
    const kindOf = new Map(sources.map((s) => [s.name, s]));
    let direct = 0;
    let ota = 0;
    let other = 0;
    let directRevenue = 0n;
    let otaRevenue = 0n;
    let leakage = 0n;
    for (const r of repeat) {
      const src = kindOf.get(r.channel);
      const c = r.channel === 'WEB' ? { group: 'DIRECT' as const } : classifyChannel({ channel: r.channel, sourceKind: src?.kind ?? null, agentKind: r.agent?.kind ?? null, agentName: r.agent?.name ?? null, segment: r.segment });
      const v = repRev.get(r.id) ?? 0n;
      if (c.group === 'DIRECT') (direct++, (directRevenue += v));
      else if (c.group === 'OTA') {
        ota++;
        otaRevenue += v;
        leakage += commissionOf(v, src?.commissionBp ?? avgOtaBp);
      } else other++;
    }
    const optedOut = await this.prisma.guest.count({ where: { marketingOptOutAt: { not: null }, reservations: { some: { propertyId } } } });
    return {
      from, to, avgOtaBp,
      windows: byWindow,
      totals: { issued: offers.length, redeemed: byWindow.reduce((a, w) => a + w.redeemed, 0), revenue: byWindow.reduce((a, w) => a + w.revenue, 0n), commissionAvoided: byWindow.reduce((a, w) => a + w.commissionAvoided, 0n) },
      repeat: { bookings: repeat.length, direct, ota, other, directPct: pct1(direct, repeat.length), directRevenue, otaRevenue, otaCommission: leakage },
      optedOut,
    };
  }
}

@Controller()
export class WinbackController {
  constructor(private readonly svc: WinbackService) {}

  @Allow(VIEW, 'param:propertyId')
  @Perm('SM.WINBACK')
  @Get('properties/:propertyId/winback')
  report(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.svc.report(propertyId, from, to);
  }

  @Allow(VIEW, 'param:propertyId')
  @Perm('SM.WINBACK')
  @Get('properties/:propertyId/winback-offers')
  offers(@Param('propertyId') propertyId: string, @Query('status') status?: string) {
    return this.svc.offers(propertyId, status);
  }

  @Allow(VIEW, 'param:propertyId')
  @Perm('SM.WINBACK')
  @Get('properties/:propertyId/winback-settings')
  setting(@Param('propertyId') propertyId: string) {
    return this.svc.getSetting(propertyId);
  }

  @Allow([Role.MANAGER, Role.SALES], 'param:propertyId')
  @Perm('SM.WINBACK')
  @Put('properties/:propertyId/winback-settings')
  save(@Param('propertyId') propertyId: string, @Body() dto: WinbackSettingDto, @CurrentUser() u: AuthUser) {
    return this.svc.saveSetting(propertyId, dto, u);
  }

  @Allow([Role.MANAGER, Role.SALES], 'param:propertyId')
  @Perm('SM.WINBACK')
  @Post('properties/:propertyId/winback/run')
  run(@Param('propertyId') propertyId: string, @CurrentUser() u: AuthUser) {
    return this.svc.run(propertyId, u.username);
  }

  @Allow([Role.MANAGER, Role.SALES], 'any')
  @Perm('SM.WINBACK')
  @Post('winback-offers/:id/reopen')
  reopen(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.reopen(id, u);
  }
}

