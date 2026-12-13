import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Logger, Module, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { ReservationStatus, Role } from '@lc/db';
import { addDays, costRatioPct, fromDbDate, lowestOta, META_CHANNEL_LABEL, META_CHANNELS, metaChannelOf, metaCost, nightsBetween, OTA_CHANNEL_LABEL, OTA_CHANNELS, parityCheck, toDbDate, type IsoDate, type MetaChannel, type OtaChannel } from '@lc/shared';
import { can, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { publicNightlyRate } from '../booking/public-rate';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { ChannelMixController, ChannelMixService } from './concentration';
import { ChannelThrottleController, ChannelThrottleService } from './throttle';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TZ = 7 * 3_600_000;
const today = () => new Date(Date.now() + TZ).toISOString().slice(0, 10) as IsoDate;
const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d;
};
/** Web trực tiếp được cao hơn OTA tối đa bao nhiêu phần vạn (mặc định 0: không được cao hơn) */
export const parityTolerance = () => envNum('PARITY_TOLERANCE_BP', 0);
/** Giá OTA nhập quá bao nhiêu giờ thì không dùng để so (đã cũ) */
export const parityMaxAgeHours = () => envNum('PARITY_OBS_MAX_AGE_HOURS', 72);
const SOLD = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];
const PARITY_ROLES: Role[] = [Role.MANAGER, Role.SALES];
const META_ROLES: Role[] = [Role.MANAGER, Role.SALES];

export class OtaRateInput {
  @IsUUID() roomTypeId!: string;
  @Matches(DATE) stayDate!: string;
  @IsIn([...OTA_CHANNELS]) channel!: OtaChannel;
  @Matches(/^\d{4,10}$/, { message: 'Giá là số đồng' }) rate!: string;
}
export class OtaRatesDto {
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => OtaRateInput) rates!: OtaRateInput[];
  @IsOptional() @IsIn(['MANUAL', 'CSV']) source?: 'MANUAL' | 'CSV';
}
export class ParityQuery {
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
}
export class ParityAckDto {
  @IsString() @MinLength(5) @MaxLength(300) note!: string;
}
export class MetaSettingDto {
  @IsString() propertyId!: string;
  @IsIn([...META_CHANNELS]) channel!: MetaChannel;
  @IsIn(['CPC', 'COMMISSION', 'FREE']) costModel!: 'CPC' | 'COMMISSION' | 'FREE';
  @IsOptional() @IsInt() @Min(0) @Max(5000) commissionBp?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class MetaCostRow {
  @Matches(DATE) date!: string;
  @IsInt() @Min(0) @Max(10_000_000) clicks!: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000) impressions?: number;
  @Matches(/^\d{1,12}$/) cost!: string;
}
export class MetaCostsDto {
  @IsString() propertyId!: string;
  @IsIn([...META_CHANNELS]) channel!: MetaChannel;
  @IsArray() @ArrayMaxSize(400) @ValidateNested({ each: true }) @Type(() => MetaCostRow) rows!: MetaCostRow[];
  @IsOptional() @IsIn(['MANUAL', 'CSV']) source?: 'MANUAL' | 'CSV';
}
export class MetaReportQuery {
  @Matches(DATE) from!: string;
  @Matches(DATE) to!: string;
  @IsOptional() @IsString() propertyId?: string;
}

/**
 * Phase 110: giá ngang bằng (parity). Giá web trực tiếp = đúng giá web đặt phòng đang bán (giá công bố của hạng phòng);
 * giá OTA = giá của chính cơ sở trên từng OTA do người nhập tay / CSV (không tự lấy, không đẩy giá lên OTA).
 * Đêm nào web đắt hơn OTA rẻ nhất quá PARITY_TOLERANCE_BP thì mở cảnh báo; giá về ngang bằng thì tự đóng.
 * Hệ thống chưa có giá thành viên riêng trên web, nên chỉ so giá công bố.
 */
@Injectable()
export class ParityService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Parity');
  private timer?: NodeJS.Timeout;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = envNum('PARITY_SCAN_MS', 3_600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scanAll().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async setRates(propertyId: string, dto: OtaRatesDto, u: AuthUser) {
    const types = await this.prisma.roomType.findMany({ where: { propertyId }, select: { id: true } });
    const ok = new Set(types.map((t) => t.id));
    const t0 = addDays(today(), -1);
    const t1 = addDays(today(), 400);
    for (const r of dto.rates) {
      if (!ok.has(r.roomTypeId)) throw new BadRequestException('Có hạng phòng không thuộc cơ sở');
      if (r.stayDate < t0 || r.stayDate > t1) throw new BadRequestException(`Đêm ${r.stayDate.split('-').reverse().join('/')} ngoài khoảng nhập được (hôm qua đến 400 ngày tới)`);
    }
    const source = dto.source ?? 'MANUAL';
    await this.prisma.$transaction(async (tx) => {
      for (const r of dto.rates) {
        const key = { propertyId, roomTypeId: r.roomTypeId, stayDate: toDbDate(r.stayDate), channel: r.channel };
        await tx.otaRateObservation.upsert({ where: { propertyId_roomTypeId_stayDate_channel: key }, create: { ...key, rate: BigInt(r.rate), source, capturedBy: u.username }, update: { rate: BigInt(r.rate), source, capturedAt: new Date(), capturedBy: u.username } });
      }
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'parity.rates', entity: 'ota_rate_observation', after: { count: dto.rates.length, source } });
    });
    const scan = await this.scan(propertyId);
    return { saved: dto.rates.length, ...scan };
  }

  /** Lưới so giá theo hạng phòng × đêm (mặc định 30 đêm tới) */
  async grid(propertyId: string, q: ParityQuery) {
    const from = (q.from ?? today()) as IsoDate;
    const to = (q.to ?? addDays(from, 30)) as IsoDate;
    const nights = nightsBetween(from, addDays(to, 1));
    if (nights.length > 92) throw new BadRequestException('Tối đa 92 đêm');
    const types = await this.prisma.roomType.findMany({ where: { propertyId, isSellable: true, isActive: true }, select: { id: true, code: true, name: true, baseRate: true }, orderBy: { baseRate: 'asc' } });
    const fresh = new Date(Date.now() - parityMaxAgeHours() * 3_600_000);
    const obs = await this.prisma.otaRateObservation.findMany({ where: { propertyId, stayDate: { gte: toDbDate(from), lte: toDbDate(to) } } });
    const alerts = await this.prisma.rateParityAlert.findMany({ where: { propertyId, status: { not: 'RESOLVED' }, stayDate: { gte: toDbDate(from), lte: toDbDate(to) } } });
    const tol = parityTolerance();
    const rows = types.map((t) => ({
      roomTypeId: t.id, code: t.code, name: t.name,
      nights: nights.map((n) => {
        const direct = publicNightlyRate(t);
        const mine = obs.filter((o) => o.roomTypeId === t.id && fromDbDate(o.stayDate) === n);
        const live = mine.filter((o) => o.capturedAt >= fresh);
        const low = lowestOta(live);
        const c = low ? parityCheck(direct, low.rate, tol) : null;
        return {
          night: n, direct,
          ota: mine.map((o) => ({ channel: o.channel, rate: o.rate, capturedAt: o.capturedAt, stale: o.capturedAt < fresh })),
          lowest: low ? { channel: low.channel, rate: low.rate } : null,
          diffBp: c?.diffBp ?? null,
          status: !low ? 'NO_DATA' : c!.breach ? 'BREACH' : 'OK',
          alerts: alerts.filter((a) => a.roomTypeId === t.id && fromDbDate(a.stayDate) === n).map((a) => ({ id: a.id, channel: a.channel, status: a.status })),
        };
      }),
    }));
    const cells = rows.flatMap((r) => r.nights);
    return { propertyId, from, to, toleranceBp: tol, maxAgeHours: parityMaxAgeHours(), channels: OTA_CHANNELS.map((c) => ({ code: c, label: OTA_CHANNEL_LABEL[c] })), rows, breaches: cells.filter((c) => c.status === 'BREACH').length, noData: cells.filter((c) => c.status === 'NO_DATA').length };
  }

  /** Mở / cập nhật / đóng cảnh báo cho các đêm từ hôm nay của một cơ sở */
  async scan(propertyId: string) {
    const from = today();
    const fresh = new Date(Date.now() - parityMaxAgeHours() * 3_600_000);
    const tol = parityTolerance();
    const obs = await this.prisma.otaRateObservation.findMany({ where: { propertyId, stayDate: { gte: toDbDate(from) }, capturedAt: { gte: fresh } } });
    const types = new Map((await this.prisma.roomType.findMany({ where: { propertyId }, select: { id: true, baseRate: true, name: true } })).map((t) => [t.id, t]));
    const breaches = new Map<string, { roomTypeId: string; stayDate: Date; channel: string; direct: bigint; ota: bigint; diffBp: number }>();
    for (const o of obs) {
      const t = types.get(o.roomTypeId);
      if (!t) continue;
      const direct = publicNightlyRate(t);
      const c = parityCheck(direct, o.rate, tol);
      if (c.breach) breaches.set(`${o.roomTypeId}|${fromDbDate(o.stayDate)}|${o.channel}`, { roomTypeId: o.roomTypeId, stayDate: o.stayDate, channel: o.channel, direct, ota: o.rate, diffBp: c.diffBp });
    }
    const open = await this.prisma.rateParityAlert.findMany({ where: { propertyId, status: { not: 'RESOLVED' } } });
    let opened = 0, resolved = 0;
    const fresh_: { roomType: string; night: string; channel: string; direct: string; ota: string; diffPct: number }[] = [];
    for (const a of open) {
      const k = `${a.roomTypeId}|${fromDbDate(a.stayDate)}|${a.channel}`;
      const b = breaches.get(k);
      if (b) {
        await this.prisma.rateParityAlert.update({ where: { id: a.id }, data: { directRate: b.direct, otaRate: b.ota, diffBp: b.diffBp, lastSeenAt: new Date() } });
        breaches.delete(k);
      } else {
        await this.prisma.rateParityAlert.update({ where: { id: a.id }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
        resolved++;
      }
    }
    for (const b of breaches.values()) {
      await this.prisma.rateParityAlert.create({ data: { propertyId, roomTypeId: b.roomTypeId, stayDate: b.stayDate, channel: b.channel, directRate: b.direct, otaRate: b.ota, diffBp: b.diffBp } });
      opened++;
      fresh_.push({ roomType: types.get(b.roomTypeId)?.name ?? b.roomTypeId, night: fromDbDate(b.stayDate), channel: b.channel, direct: b.direct.toString(), ota: b.ota.toString(), diffPct: b.diffBp / 100 });
    }
    const url = process.env.PARITY_WEBHOOK_URL;
    if (fresh_.length && url) await this.hooks?.enqueue('parity.breach', url, { propertyId, title: `Giá web đắt hơn OTA: ${fresh_.length} đêm mới`, items: fresh_.slice(0, 50) }).catch((e) => this.log.warn((e as Error).message));
    return { opened, resolved, open: open.length - resolved + opened };
  }

  async scanAll() {
    if (this.redis && !(await this.redis.tryLock('parity-scan', 10 * 60_000))) return;
    const props = await this.prisma.otaRateObservation.findMany({ where: { stayDate: { gte: toDbDate(today()) } }, distinct: ['propertyId'], select: { propertyId: true } });
    for (const p of props) await this.scan(p.propertyId);
  }

  async alerts(propertyId: string) {
    const rows = await this.prisma.rateParityAlert.findMany({ where: { propertyId, status: { not: 'RESOLVED' } }, orderBy: [{ stayDate: 'asc' }, { diffBp: 'desc' }], take: 300 });
    const types = new Map((await this.prisma.roomType.findMany({ where: { propertyId }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return rows.map((a) => ({ ...a, stayDate: fromDbDate(a.stayDate), roomType: types.get(a.roomTypeId) ?? a.roomTypeId }));
  }

  async ack(propertyId: string, id: string, dto: ParityAckDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.rateParityAlert.findUnique({ where: { id } });
      if (!a || a.propertyId !== propertyId) throw new NotFoundException('Không có cảnh báo');
      if (a.status !== 'OPEN') throw new BadRequestException('Cảnh báo đã ghi nhận hoặc đã xong');
      const n = await tx.rateParityAlert.update({ where: { id }, data: { status: 'ACKED', ackBy: u.username, ackAt: new Date(), ackNote: dto.note.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'parity.ack', entity: 'rate_parity_alert', entityId: id, after: { note: dto.note.trim() } });
      return n;
    });
  }
}

/**
 * Phase 110: meta-search. Nguồn đặt phòng nhận từ thẻ UTM trên web đặt phòng (Google Hotel Ads, Tripadvisor);
 * chi phí = tiền bấm đã nhập (CPC) hoặc hoa hồng theo doanh thu phòng (COMMISSION); so với hoa hồng OTA cùng kỳ.
 */
@Injectable()
export class MetaSearchService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private assert(u: AuthUser, propertyId: string) {
    if (!can(u, META_ROLES, propertyId)) throw new ForbiddenException(`Không có quyền tiếp thị tại ${propertyId}`);
  }

  async settings(u: AuthUser, propertyId?: string) {
    const rows = await this.prisma.metaSearchSetting.findMany({ where: propertyId ? { propertyId } : {}, orderBy: [{ propertyId: 'asc' }, { channel: 'asc' }] });
    return rows.filter((r) => can(u, META_ROLES, r.propertyId));
  }

  async setSetting(dto: MetaSettingDto, u: AuthUser) {
    this.assert(u, dto.propertyId);
    const data = { costModel: dto.costModel, commissionBp: dto.costModel === 'COMMISSION' ? dto.commissionBp ?? 0 : 0, isActive: dto.isActive ?? true, updatedBy: u.username };
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.metaSearchSetting.upsert({ where: { propertyId_channel: { propertyId: dto.propertyId, channel: dto.channel } }, create: { propertyId: dto.propertyId, channel: dto.channel, ...data }, update: data });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'meta.setting', entity: 'meta_search_setting', entityId: `${dto.propertyId}:${dto.channel}`, after: data });
      return r;
    });
  }

  async setCosts(dto: MetaCostsDto, u: AuthUser) {
    this.assert(u, dto.propertyId);
    const source = dto.source ?? 'MANUAL';
    await this.prisma.$transaction(async (tx) => {
      for (const r of dto.rows) {
        const key = { propertyId: dto.propertyId, channel: dto.channel, costDate: toDbDate(r.date) };
        const data = { clicks: r.clicks, impressions: r.impressions ?? null, cost: BigInt(r.cost), source, createdBy: u.username };
        await tx.metaSearchCost.upsert({ where: { propertyId_channel_costDate: key }, create: { ...key, ...data }, update: data });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'meta.costs', entity: 'meta_search_cost', after: { channel: dto.channel, rows: dto.rows.length, source } });
    });
    return { saved: dto.rows.length };
  }

  async report(q: MetaReportQuery, u: AuthUser) {
    if (q.from > q.to) throw new BadRequestException('Từ ngày phải trước đến ngày');
    const all = (await this.prisma.property.findMany({ where: { status: { not: 'CLOSED' } }, select: { id: true, name: true } })).filter((p) => can(u, META_ROLES, p.id));
    if (q.propertyId && !all.some((p) => p.id === q.propertyId)) throw new ForbiddenException('Bạn không xem được cơ sở này');
    const ids = q.propertyId ? [q.propertyId] : all.map((p) => p.id);
    const res = await this.prisma.reservation.findMany({
      where: { propertyId: { in: ids }, status: { in: SOLD }, houseUse: false, checkIn: { gte: toDbDate(q.from), lte: toDbDate(q.to) } },
      select: { propertyId: true, agentId: true, utmSource: true, utmMedium: true, utmCampaign: true, checkIn: true, checkOut: true, commission: { select: { amount: true } }, rooms: { select: { ratePerNight: true, extraBeds: true, extraBedRate: true, nightRates: { select: { rate: true } } } } },
    });
    const settings = await this.prisma.metaSearchSetting.findMany({ where: { propertyId: { in: ids } } });
    const costs = await this.prisma.metaSearchCost.groupBy({ by: ['propertyId', 'channel'], where: { propertyId: { in: ids }, costDate: { gte: toDbDate(q.from), lte: toDbDate(q.to) } }, _sum: { clicks: true, impressions: true, cost: true } });
    type Acc = { bookings: number; roomNights: number; revenue: bigint };
    const meta = new Map<string, Acc>();
    let otaGross = 0n, otaCommission = 0n, directGross = 0n, directBookings = 0;
    for (const r of res) {
      const nights = nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).length;
      let gross = 0n;
      for (const rm of r.rooms) gross += (rm.nightRates.length ? rm.nightRates.reduce((s, n) => s + n.rate, 0n) : rm.ratePerNight * BigInt(nights)) + rm.extraBedRate * BigInt(rm.extraBeds * nights);
      const ch = metaChannelOf(r);
      if (ch) {
        const k = `${r.propertyId}|${ch}`;
        const a = meta.get(k) ?? meta.set(k, { bookings: 0, roomNights: 0, revenue: 0n }).get(k)!;
        a.bookings++; a.roomNights += nights * r.rooms.length; a.revenue += gross;
      } else if (r.agentId && r.commission) { otaGross += gross; otaCommission += r.commission.amount; }
      else if (!r.agentId) { directGross += gross; directBookings++; }
    }
    const rows: Record<string, unknown>[] = [];
    for (const p of all.filter((x) => ids.includes(x.id))) {
      for (const ch of META_CHANNELS) {
        const s = settings.find((x) => x.propertyId === p.id && x.channel === ch);
        const c = costs.find((x) => x.propertyId === p.id && x.channel === ch);
        const a = meta.get(`${p.id}|${ch}`) ?? { bookings: 0, roomNights: 0, revenue: 0n };
        if (!s && !c && !a.bookings) continue;
        const clicks = c?._sum.clicks ?? 0;
        const cpcCost = c?._sum.cost ?? 0n;
        const model = s?.costModel ?? (cpcCost > 0n ? 'CPC' : 'FREE');
        const cost = metaCost(model, { cpcCost, revenue: a.revenue, commissionBp: s?.commissionBp ?? 0 });
        rows.push({
          propertyId: p.id, property: p.name, channel: ch, label: META_CHANNEL_LABEL[ch], costModel: model, commissionBp: s?.commissionBp ?? 0, configured: !!s,
          clicks, impressions: c?._sum.impressions ?? null, ...a, cost,
          costRatioPct: costRatioPct(cost, a.revenue),
          cpa: a.bookings ? cost / BigInt(a.bookings) : null,
          conversionPct: clicks ? Math.round((a.bookings * 10_000) / clicks) / 100 : null,
        });
      }
    }
    const tot = rows.reduce<{ cost: bigint; revenue: bigint; bookings: number }>((s, r) => ({ cost: s.cost + (r.cost as bigint), revenue: s.revenue + (r.revenue as bigint), bookings: s.bookings + (r.bookings as number) }), { cost: 0n, revenue: 0n, bookings: 0 });
    return {
      from: q.from, to: q.to, propertyIds: ids, rows,
      total: { ...tot, costRatioPct: costRatioPct(tot.cost, tot.revenue) },
      benchmark: { otaCommissionPct: costRatioPct(otaCommission, otaGross), otaGross, otaCommission, directGross, directBookings },
    };
  }
}

@Controller()
export class DistributionController {
  constructor(private readonly parity: ParityService, private readonly meta: MetaSearchService) {}

  @Allow(PARITY_ROLES, 'param:propertyId') @Perm('RM.PARITY') @Get('properties/:propertyId/parity')
  grid(@Param('propertyId') pid: string, @Query() q: ParityQuery) {
    return this.parity.grid(pid, q);
  }

  @Allow(PARITY_ROLES, 'param:propertyId') @Perm('RM.PARITY') @Put('properties/:propertyId/parity/rates')
  rates(@Param('propertyId') pid: string, @Body() dto: OtaRatesDto, @CurrentUser() u: AuthUser) {
    return this.parity.setRates(pid, dto, u);
  }

  @Allow(PARITY_ROLES, 'param:propertyId') @Perm('RM.PARITY') @Get('properties/:propertyId/parity/alerts')
  alerts(@Param('propertyId') pid: string) {
    return this.parity.alerts(pid);
  }

  @Allow(PARITY_ROLES, 'param:propertyId') @Perm('RM.PARITY') @Post('properties/:propertyId/parity/scan')
  scan(@Param('propertyId') pid: string) {
    return this.parity.scan(pid);
  }

  @Allow(PARITY_ROLES, 'param:propertyId') @Perm('RM.PARITY') @Post('properties/:propertyId/parity/alerts/:id/ack')
  ack(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ParityAckDto, @CurrentUser() u: AuthUser) {
    return this.parity.ack(pid, id, dto, u);
  }

  @Allow(META_ROLES, 'any') @Perm('SM.META') @Get('marketing/meta-search/settings')
  settings(@Query('propertyId') pid: string | undefined, @CurrentUser() u: AuthUser) {
    return this.meta.settings(u, pid);
  }

  @Allow(META_ROLES, 'any') @Perm('SM.META') @Put('marketing/meta-search/settings')
  setSetting(@Body() dto: MetaSettingDto, @CurrentUser() u: AuthUser) {
    return this.meta.setSetting(dto, u);
  }

  @Allow(META_ROLES, 'any') @Perm('SM.META') @Put('marketing/meta-search/costs')
  setCosts(@Body() dto: MetaCostsDto, @CurrentUser() u: AuthUser) {
    return this.meta.setCosts(dto, u);
  }

  @Allow(META_ROLES, 'any') @Perm('SM.META') @Get('marketing/meta-search/report')
  report(@Query() q: MetaReportQuery, @CurrentUser() u: AuthUser) {
    return this.meta.report(q, u);
  }
}

@Module({ controllers: [DistributionController, ChannelThrottleController, ChannelMixController], providers: [ParityService, MetaSearchService, ChannelThrottleService, ChannelMixService] })
export class DistributionModule {}
