import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { ChannelClosureStatus, Prisma, ReservationStatus, Role, RoomNightKind, ThrottleAction } from '@lc/db';
import { addDays, COMMISSION_TIER_LABEL, commissionTier, fromDbDate, hasRooms, nightsBetween, occupancyPct, shouldLift, THROTTLE_ACTION_LABEL, throttleDecisions, toDbDate, type IsoDate, type ThrottleDecision } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { SELLABLE_ROOM, SOLD_NIGHT } from '../common/sellable';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RM_ROLES: Role[] = [Role.MANAGER, Role.SALES];
const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d;
};
/** Khoảng đệm khi mở lại kênh: công suất phải xuống dưới ngưỡng đóng trừ số điểm này */
export const throttleHysteresis = () => envNum('CHANNEL_THROTTLE_HYSTERESIS_PCT', 3);

export class ChannelCommissionDto {
  @IsString() @MinLength(1) @MaxLength(60) name!: string;
  @ValidateIf((o) => o.commissionBp !== null) @IsInt() @Min(0) @Max(5000) commissionBp!: number | null;
}
export class ThrottleRuleDto {
  @IsInt() @Min(50) @Max(100) occupancyPct!: number;
  @IsInt() @Min(0) @Max(5000) minCommissionBp!: number;
  @IsIn(['CLOSE', 'MIN_STAY']) action!: 'CLOSE' | 'MIN_STAY';
  @ValidateIf((o) => o.action === 'MIN_STAY') @IsInt() @Min(2) @Max(30) minStay?: number;
  @IsOptional() @IsInt() @Min(1) @Max(365) horizonDays?: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class ClosureApplyDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids!: string[];
  @IsIn(['CLOSE', 'LIFT']) kind!: 'CLOSE' | 'LIFT';
}
export class ThrottleBoardQuery {
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
}

/**
 * Phase 117: kênh OTA hoa hồng cao bị đóng / hạn chế khi công suất đêm lưu trú đạt ngưỡng (vd ≥ 82%), để phòng cuối dành cho
 * kênh hoa hồng thấp và web trực tiếp. PMS tính và lưu lịch đóng / mở (channel_closures), báo realtime + webhook; không đẩy lên kênh
 * (OneCMS chỉ đọc): người phụ trách đóng trên kênh rồi bấm "Đã đóng trên kênh". Đặt phòng nhập từ kênh đang đóng phải có lý do.
 */
@Injectable()
export class ChannelThrottleService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ChannelThrottle');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return;
    const every = envNum('CHANNEL_THROTTLE_SCAN_MS', 900_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scanAll().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private need(u: AuthUser, propertyId: string) {
    if (!hasPerm(u, 'RM.CHANNEL', propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền quản lý kênh (RM.CHANNEL)');
  }

  async channels(propertyId: string) {
    const rows = await this.prisma.bookingSource.findMany({ where: { propertyId }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
    return rows.map((s) => ({ id: s.id, name: s.name, kind: s.kind, isActive: s.isActive, commissionBp: s.commissionBp, tier: commissionTier(s.commissionBp), tierLabel: s.commissionBp === null && (s.kind === 'OTA' || s.kind === 'AGENT') ? 'Chưa khai hoa hồng (không tự đóng)' : COMMISSION_TIER_LABEL[commissionTier(s.commissionBp)] }));
  }

  async setCommission(propertyId: string, dto: ChannelCommissionDto, u: AuthUser) {
    this.need(u, propertyId);
    const src = await this.prisma.bookingSource.findUnique({ where: { propertyId_name: { propertyId, name: dto.name.trim() } } });
    if (!src) throw new NotFoundException('Không có nguồn đặt này ở cơ sở');
    if (dto.commissionBp && src.kind !== 'OTA' && src.kind !== 'AGENT') throw new BadRequestException('Chỉ khai hoa hồng cho kênh OTA hoặc đại lý');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.bookingSource.update({ where: { id: src.id }, data: { commissionBp: dto.commissionBp } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'rm.channel_commission', entity: 'booking_source', entityId: src.id, before: { commissionBp: src.commissionBp }, after: { name: src.name, commissionBp: row.commissionBp } });
      return { name: row.name, commissionBp: row.commissionBp, tier: commissionTier(row.commissionBp) };
    });
  }

  async rules(propertyId: string) {
    const rows = await this.prisma.channelThrottleRule.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { occupancyPct: 'asc' }, { createdAt: 'desc' }], include: { _count: { select: { closures: { where: { status: ChannelClosureStatus.OPEN } } } } } });
    return rows.map(({ _count, ...r }) => ({ ...r, actionLabel: THROTTLE_ACTION_LABEL[r.action], openClosures: _count.closures }));
  }

  async createRule(propertyId: string, dto: ThrottleRuleDto, u: AuthUser) {
    this.need(u, propertyId);
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { kind: true } });
    if (!p || !hasRooms(p.kind)) throw new NotFoundException('Không có cơ sở lưu trú');
    const rule = await this.prisma.$transaction(async (tx) => {
      const r = await tx.channelThrottleRule.create({
        data: { propertyId, occupancyPct: dto.occupancyPct, minCommissionBp: dto.minCommissionBp, action: dto.action, minStay: dto.action === 'MIN_STAY' ? dto.minStay! : null, horizonDays: dto.horizonDays ?? 90, note: dto.note?.trim() || null, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'rm.throttle_rule', entity: 'channel_throttle_rule', entityId: r.id, after: { occupancyPct: r.occupancyPct, minCommissionBp: r.minCommissionBp, action: r.action, minStay: r.minStay, horizonDays: r.horizonDays } });
      return r;
    });
    const scan = await this.scan(propertyId, u.username);
    return { rule, scan };
  }

  async deactivateRule(propertyId: string, id: string, u: AuthUser) {
    this.need(u, propertyId);
    const r = await this.prisma.channelThrottleRule.findUnique({ where: { id } });
    if (!r || r.propertyId !== propertyId) throw new NotFoundException('Không có quy tắc');
    if (!r.isActive) throw new ConflictException('Quy tắc đã ngừng dùng');
    await this.prisma.$transaction(async (tx) => {
      await tx.channelThrottleRule.update({ where: { id }, data: { isActive: false, deactivatedBy: u.username, deactivatedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'rm.throttle_rule_off', entity: 'channel_throttle_rule', entityId: id, before: { isActive: true }, after: { isActive: false } });
    });
    return this.scan(propertyId, u.username);
  }

  /** Công suất từng đêm [from, to): đêm phòng đã bán + bán vượt chưa xếp phòng, trên số phòng bán được */
  async occupancy(db: Tx | PrismaService, propertyId: string, from: IsoDate, to: IsoDate) {
    const nights = from < to ? nightsBetween(from, to) : [];
    const [rooms, sold, ob] = await Promise.all([
      db.room.count({ where: { ...SELLABLE_ROOM, propertyId } }),
      db.roomNight.groupBy({ by: ['night'], where: { propertyId, kind: RoomNightKind.OCCUPIED, night: { gte: toDbDate(from), lt: toDbDate(to) }, ...SOLD_NIGHT }, _count: { _all: true } }),
      db.reservation.findMany({ where: { propertyId, overbooked: true, status: ReservationStatus.CONFIRMED, checkIn: { lt: toDbDate(to) }, checkOut: { gt: toDbDate(from) } }, select: { checkIn: true, checkOut: true, waitlistRooms: true } }),
    ]);
    const by = new Map(sold.map((s) => [fromDbDate(s.night), s._count._all]));
    for (const r of ob) for (const n of nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut))) if (n >= from && n < to) by.set(n, (by.get(n) ?? 0) + (r.waitlistRooms ?? 1));
    return { rooms, nights: nights.map((n) => ({ date: n, sold: by.get(n) ?? 0, occupancyPct: occupancyPct(by.get(n) ?? 0, rooms) })) };
  }

  async scanAll() {
    const props = await this.prisma.channelThrottleRule.findMany({ where: { isActive: true }, distinct: ['propertyId'], select: { propertyId: true } });
    const withOpen = await this.prisma.channelClosure.findMany({ where: { status: ChannelClosureStatus.OPEN }, distinct: ['propertyId'], select: { propertyId: true } });
    const ids = [...new Set([...props, ...withOpen].map((p) => p.propertyId))];
    const out = [];
    for (const id of ids) out.push(await this.scan(id));
    return out;
  }

  /** Quét đêm từ ngày kinh doanh: mở lịch đóng mới, mở lại kênh khi công suất xuống dưới ngưỡng trừ khoảng đệm hoặc quy tắc ngừng */
  async scan(propertyId: string, actor = 'system') {
    const res = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'throttle:' + propertyId}))`;
      const p = await tx.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
      if (!p) throw new NotFoundException('Không có cơ sở');
      const bd = fromDbDate(p.businessDate);
      const [rules, channels, open] = await Promise.all([
        tx.channelThrottleRule.findMany({ where: { propertyId, isActive: true } }),
        tx.bookingSource.findMany({ where: { propertyId }, select: { name: true, kind: true, commissionBp: true, isActive: true } }),
        tx.channelClosure.findMany({ where: { propertyId, status: ChannelClosureStatus.OPEN, stayDate: { gte: p.businessDate } }, include: { rule: { select: { isActive: true, minCommissionBp: true } } } }),
      ]);
      const horizon = Math.max(0, ...rules.map((r) => r.horizonDays), ...open.map((c) => Math.round((Date.parse(fromDbDate(c.stayDate)) - Date.parse(bd)) / 86_400_000) + 1));
      const to = addDays(bd, Math.max(1, horizon));
      const occ = await this.occupancy(tx, propertyId, bd, to);
      const hyst = throttleHysteresis();
      const opened: (ThrottleDecision & { stayDate: string; occupancyPct: number })[] = [];
      const lifted: { channel: string; stayDate: string; occupancyPct: number }[] = [];
      const openKey = new Map(open.map((c) => [`${c.channel}|${fromDbDate(c.stayDate)}`, c]));
      const now = new Date();
      for (const n of occ.nights) {
        const ahead = Math.round((Date.parse(n.date) - Date.parse(bd)) / 86_400_000);
        const decisions = throttleDecisions(rules.filter((r) => ahead < r.horizonDays).map((r) => ({ id: r.id, occupancyPct: r.occupancyPct, minCommissionBp: r.minCommissionBp, action: r.action, minStay: r.minStay })), channels, n.occupancyPct);
        const decided = new Set<string>();
        for (const d of decisions) {
          decided.add(d.channel);
          const cur = openKey.get(`${d.channel}|${n.date}`);
          if (cur && cur.action === d.action && cur.minStay === d.minStay) continue;
          if (cur) {
            await tx.channelClosure.update({ where: { id: cur.id }, data: { status: ChannelClosureStatus.LIFTED, liftedAt: now, liftOccupancyPct: n.occupancyPct } });
            lifted.push({ channel: cur.channel, stayDate: n.date, occupancyPct: n.occupancyPct });
          }
          await tx.channelClosure.create({ data: { propertyId, ruleId: d.ruleId, channel: d.channel, stayDate: toDbDate(n.date), action: d.action as ThrottleAction, minStay: d.minStay, commissionBp: d.commissionBp, thresholdPct: d.thresholdPct, occupancyPct: n.occupancyPct } });
          opened.push({ ...d, stayDate: n.date, occupancyPct: n.occupancyPct });
        }
        for (const c of open.filter((x) => fromDbDate(x.stayDate) === n.date && !decided.has(x.channel))) {
          const ch = channels.find((x) => x.name === c.channel);
          const stillQualifies = c.rule.isActive && !!ch && ch.isActive && (ch.commissionBp ?? 0) >= c.rule.minCommissionBp && (ch.commissionBp ?? 0) > 0;
          if (stillQualifies && !shouldLift(n.occupancyPct, c.thresholdPct, hyst)) continue;
          await tx.channelClosure.update({ where: { id: c.id }, data: { status: ChannelClosureStatus.LIFTED, liftedAt: now, liftOccupancyPct: n.occupancyPct } });
          lifted.push({ channel: c.channel, stayDate: n.date, occupancyPct: n.occupancyPct });
        }
      }
      if (opened.length || lifted.length) {
        await this.audit.log(tx, { actor, propertyId, action: 'rm.channel_throttle', entity: 'property', entityId: propertyId, after: { opened: opened.map((o) => `${o.channel} ${o.stayDate} ${o.action}${o.minStay ? ` ${o.minStay}` : ''} (${o.occupancyPct}%)`), lifted: lifted.map((l) => `${l.channel} ${l.stayDate} (${l.occupancyPct}%)`) } });
      }
      return { propertyId, opened, lifted };
    });
    if (res.opened.length || res.lifted.length) {
      const payload = { propertyId, opened: res.opened.map((o) => ({ channel: o.channel, stayDate: o.stayDate, action: o.action, minStay: o.minStay, occupancyPct: o.occupancyPct })), lifted: res.lifted };
      this.rt?.emit([`property:${propertyId}`], 'channel.throttle', payload);
      await this.hooks?.enqueue('channel.throttle', process.env.CHANNEL_THROTTLE_WEBHOOK_URL, payload).catch(() => undefined);
    }
    return res;
  }

  /** Bảng theo đêm: công suất, kênh đang đóng; việc cần làm trên kênh (đóng / mở lại); đặt phòng lọt kênh đóng */
  async board(propertyId: string, q: ThrottleBoardQuery) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const bd = fromDbDate(p.businessDate);
    const from = (q.from ?? bd) as IsoDate;
    const to = (q.to ?? addDays(from, 30)) as IsoDate;
    if (to <= from || nightsBetween(from, to).length > 120) throw new BadRequestException('Khoảng ngày 1–120 đêm');
    const [occ, closures, toApply, toLift, leaks] = await Promise.all([
      this.occupancy(this.prisma, propertyId, from, to),
      this.prisma.channelClosure.findMany({ where: { propertyId, status: ChannelClosureStatus.OPEN, stayDate: { gte: toDbDate(from), lt: toDbDate(to) } }, orderBy: [{ stayDate: 'asc' }, { channel: 'asc' }] }),
      this.prisma.channelClosure.findMany({ where: { propertyId, status: ChannelClosureStatus.OPEN, appliedAt: null, stayDate: { gte: p.businessDate } }, orderBy: [{ stayDate: 'asc' }, { channel: 'asc' }], take: 500 }),
      this.prisma.channelClosure.findMany({ where: { propertyId, status: ChannelClosureStatus.LIFTED, appliedAt: { not: null }, liftAppliedAt: null, stayDate: { gte: p.businessDate } }, orderBy: [{ stayDate: 'asc' }, { channel: 'asc' }], take: 500 }),
      this.prisma.reservation.findMany({ where: { propertyId, channelLeak: true, checkOut: { gt: toDbDate(addDays(bd, -30)) } }, select: { id: true, code: true, channel: true, checkIn: true, checkOut: true, createdAt: true, createdBy: true, status: true }, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const view = (c: (typeof closures)[number]) => ({ id: c.id, channel: c.channel, stayDate: fromDbDate(c.stayDate), action: c.action, actionLabel: THROTTLE_ACTION_LABEL[c.action], minStay: c.minStay, commissionBp: c.commissionBp, thresholdPct: c.thresholdPct, occupancyPct: c.occupancyPct, openedAt: c.openedAt, appliedAt: c.appliedAt, appliedBy: c.appliedBy, liftedAt: c.liftedAt, liftOccupancyPct: c.liftOccupancyPct });
    return {
      propertyId, from, to, businessDate: bd, rooms: occ.rooms, hysteresisPct: throttleHysteresis(),
      nights: occ.nights.map((n) => ({ ...n, closures: closures.filter((c) => fromDbDate(c.stayDate) === n.date).map(view) })),
      toApply: toApply.map(view),
      toLift: toLift.map(view),
      leaks: leaks.map((r) => ({ ...r, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut) })),
    };
  }

  /** Người phụ trách đã đóng (hoặc mở lại) trên kênh / OneCMS: ghi ai, lúc nào */
  async markApplied(propertyId: string, dto: ClosureApplyDto, u: AuthUser) {
    this.need(u, propertyId);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const where: Prisma.ChannelClosureWhereInput = dto.kind === 'CLOSE'
        ? { id: { in: dto.ids }, propertyId, status: ChannelClosureStatus.OPEN, appliedAt: null }
        : { id: { in: dto.ids }, propertyId, status: ChannelClosureStatus.LIFTED, appliedAt: { not: null }, liftAppliedAt: null };
      const n = await tx.channelClosure.updateMany({ where, data: dto.kind === 'CLOSE' ? { appliedAt: now, appliedBy: u.username } : { liftAppliedAt: now, liftAppliedBy: u.username } });
      if (!n.count) throw new ConflictException('Không có dòng nào cần đánh dấu (đã đánh dấu hoặc trạng thái đã đổi)');
      await this.audit.log(tx, { actor: u.username, propertyId, action: dto.kind === 'CLOSE' ? 'rm.channel_closed_on_channel' : 'rm.channel_reopened_on_channel', entity: 'property', entityId: propertyId, after: { count: n.count, ids: dto.ids } });
      return { updated: n.count };
    });
  }
}

@Controller()
export class ChannelThrottleController {
  constructor(private readonly svc: ChannelThrottleService) {}

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Get('properties/:propertyId/channels')
  channels(@Param('propertyId') pid: string) {
    return this.svc.channels(pid);
  }

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Put('properties/:propertyId/channels/commission')
  commission(@Param('propertyId') pid: string, @Body() dto: ChannelCommissionDto, @CurrentUser() u: AuthUser) {
    return this.svc.setCommission(pid, dto, u);
  }

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Get('properties/:propertyId/channel-throttle/rules')
  rules(@Param('propertyId') pid: string) {
    return this.svc.rules(pid);
  }

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Post('properties/:propertyId/channel-throttle/rules')
  createRule(@Param('propertyId') pid: string, @Body() dto: ThrottleRuleDto, @CurrentUser() u: AuthUser) {
    return this.svc.createRule(pid, dto, u);
  }

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Post('properties/:propertyId/channel-throttle/rules/:id/deactivate')
  deactivate(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.deactivateRule(pid, id, u);
  }

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Get('properties/:propertyId/channel-throttle')
  board(@Param('propertyId') pid: string, @Query() q: ThrottleBoardQuery) {
    return this.svc.board(pid, q);
  }

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Post('properties/:propertyId/channel-throttle/scan')
  scan(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.scan(pid, u.username);
  }

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Post('properties/:propertyId/channel-throttle/applied')
  applied(@Param('propertyId') pid: string, @Body() dto: ClosureApplyDto, @CurrentUser() u: AuthUser) {
    return this.svc.markApplied(pid, dto, u);
  }
}
