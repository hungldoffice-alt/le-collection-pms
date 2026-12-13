import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { ReservationStatus, Role, RoomNightKind } from '@lc/db';
import {
  addDays, breachKey, classifyChannel, evaluateMix, fmtDate, fromDbDate, hasRooms, MIX_BREACH_LABEL, MIX_GROUP_LABEL, MIX_WINDOW_LABEL, MIX_WINDOWS, toDbDate,
  type IsoDate, type MixBreach, type MixGroup, type MixResult, type MixRow, type MixWindow,
} from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { SOLD_NIGHT } from '../common/sellable';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';

const RM_ROLES: Role[] = [Role.MANAGER, Role.SALES];
const SOLD = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];
const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d;
};
/** Ngưỡng (phần vạn): một kênh OTA tối đa CHANNEL_OTA_MAX_PCT (40%), trực tiếp + doanh nghiệp tối thiểu CHANNEL_DIRECT_MIN_PCT (25%) */
export const mixThresholds = () => ({
  otaMaxBp: Math.round(Math.min(100, envNum('CHANNEL_OTA_MAX_PCT', 40)) * 100),
  directMinBp: Math.round(Math.min(100, envNum('CHANNEL_DIRECT_MIN_PCT', 25)) * 100),
  minRoomNights: Math.round(envNum('CHANNEL_MIX_MIN_ROOM_NIGHTS', 30)),
});

export class MixAckDto {
  @IsString() @MinLength(10, { message: 'Ghi kế hoạch xử lý ít nhất 10 ký tự' }) @MaxLength(500) note!: string;
}

type WindowMix = MixResult & { window: MixWindow; from: IsoDate; to: IsoDate };
const jsonRows = (r: MixResult['rows']) => r.map((x) => ({ channel: x.channel, group: x.group, revenue: x.revenue.toString(), roomNights: x.roomNights, bp: x.bp }));

/**
 * Phase 140: tỉ trọng doanh thu phòng theo kênh. Hai cửa sổ: 30 ngày đã qua (thực tế) và 60 ngày tới (đã đặt).
 * Một kênh OTA vượt ngưỡng (mặc định 40%) hoặc trực tiếp + doanh nghiệp dưới ngưỡng (25%) thì mở cảnh báo cho quản lý doanh thu,
 * báo realtime + webhook; hết vượt thì tự đóng. Chỉ đọc dữ liệu đặt phòng trong PMS, không lấy số từ OTA / OneCMS.
 */
@Injectable()
export class ChannelMixService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ChannelMix');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = envNum('CHANNEL_MIX_INTERVAL_MS', 6 * 3_600_000);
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

  private async businessDate(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true, kind: true } });
    if (!p || !hasRooms(p.kind)) throw new NotFoundException('Không có cơ sở lưu trú');
    return fromDbDate(p.businessDate);
  }

  /** Doanh thu phòng theo kênh trong một cửa sổ, tính theo đêm phòng có khách (giá từng đêm nếu có, không thì giá đặt) */
  async compute(propertyId: string, window: MixWindow, bd: IsoDate): Promise<WindowMix> {
    const from = window === 'TRAILING_30' ? addDays(bd, -30) : bd;
    const to = window === 'TRAILING_30' ? bd : addDays(bd, 60);
    const [nights, sources] = await Promise.all([
      this.prisma.roomNight.findMany({
        where: { propertyId, kind: RoomNightKind.OCCUPIED, night: { gte: toDbDate(from), lt: toDbDate(to) }, ...SOLD_NIGHT, reservationRoom: { reservation: { houseUse: false, status: { in: SOLD } } } },
        select: {
          night: true,
          reservationRoom: {
            select: {
              ratePerNight: true,
              nightRates: { where: { night: { gte: toDbDate(from), lt: toDbDate(to) } }, select: { night: true, rate: true } },
              reservation: { select: { channel: true, segment: true, agent: { select: { kind: true, name: true } } } },
            },
          },
        },
      }),
      this.prisma.bookingSource.findMany({ where: { propertyId }, select: { name: true, kind: true } }),
    ]);
    const kindOf = new Map(sources.map((s) => [s.name, s.kind as string]));
    const acc = new Map<string, MixRow>();
    for (const n of nights) {
      const rr = n.reservationRoom;
      if (!rr) continue;
      const d = fromDbDate(n.night);
      const rate = rr.nightRates.find((x) => fromDbDate(x.night) === d)?.rate ?? rr.ratePerNight;
      const r = rr.reservation;
      const c = classifyChannel({ channel: r.channel, sourceKind: kindOf.get(r.channel) ?? null, agentKind: r.agent?.kind ?? null, agentName: r.agent?.name ?? null, segment: r.segment });
      const k = `${c.group}|${c.channel}`;
      const row = acc.get(k) ?? { channel: c.channel, group: c.group, revenue: 0n, roomNights: 0 };
      row.revenue += rate;
      row.roomNights += 1;
      acc.set(k, row);
    }
    return { window, from, to, ...evaluateMix([...acc.values()], mixThresholds()) };
  }

  /** Tính cả hai cửa sổ, lưu ảnh chụp trong ngày kinh doanh, mở / cập nhật / đóng cảnh báo */
  async run(propertyId: string, actor = 'system') {
    const bd = await this.businessDate(propertyId);
    const mixes: WindowMix[] = [];
    for (const w of MIX_WINDOWS) mixes.push(await this.compute(propertyId, w, bd));
    const fresh: { window: MixWindow; kind: MixBreach; channel: string | null; bp: number; thresholdBp: number }[] = [];
    let resolved = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const m of mixes) {
        const data = {
          total: m.total, roomNights: m.roomNights, rows: jsonRows(m.rows), directBp: m.directBp, topOta: m.topOta?.channel ?? null, topOtaBp: m.topOta?.bp ?? null,
          breaches: m.breaches.map((b) => ({ ...b })), evaluated: m.evaluated,
        };
        await tx.channelMixSnapshot.upsert({ where: { propertyId_snapshotDate_window: { propertyId, snapshotDate: toDbDate(bd), window: m.window } }, create: { propertyId, snapshotDate: toDbDate(bd), window: m.window, ...data }, update: data });
      }
      const open = await tx.channelConcentrationAlert.findMany({ where: { propertyId, status: { not: 'RESOLVED' } } });
      const byKey = new Map(open.map((a) => [a.key, a]));
      const live = new Set<string>();
      for (const m of mixes) {
        for (const b of m.breaches) {
          const key = breachKey(m.window, b.kind, b.channel);
          live.add(key);
          const a = byKey.get(key);
          if (a) await tx.channelConcentrationAlert.update({ where: { id: a.id }, data: { lastBp: b.bp, thresholdBp: b.thresholdBp, lastSeenOn: toDbDate(bd) } });
          else {
            await tx.channelConcentrationAlert.create({ data: { propertyId, key, window: m.window, kind: b.kind, channel: b.channel, firstBp: b.bp, lastBp: b.bp, thresholdBp: b.thresholdBp, lastSeenOn: toDbDate(bd) } });
            fresh.push({ window: m.window, ...b });
          }
        }
      }
      // chỉ đóng cảnh báo của cửa sổ đủ số liệu để xét lại; cửa sổ quá mỏng thì giữ nguyên
      const judged = new Set(mixes.filter((m) => m.evaluated).map((m) => m.window as string));
      for (const a of open) {
        if (live.has(a.key) || !judged.has(a.window)) continue;
        await tx.channelConcentrationAlert.update({ where: { id: a.id }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
        resolved++;
      }
      if (fresh.length || resolved) await this.audit.log(tx, { actor, propertyId, action: 'rm.channel_mix_scan', entity: 'property', entityId: propertyId, after: { businessDate: bd, opened: fresh.map((f) => breachKey(f.window, f.kind, f.channel)), resolved } });
    });
    if (fresh.length) await this.notify(propertyId, bd, fresh);
    return { businessDate: bd, opened: fresh.length, resolved, windows: mixes.map((m) => ({ window: m.window, evaluated: m.evaluated, directBp: m.directBp, topOta: m.topOta, breaches: m.breaches.length })) };
  }

  private async notify(propertyId: string, bd: IsoDate, items: { window: MixWindow; kind: MixBreach; channel: string | null; bp: number; thresholdBp: number }[]) {
    const pct = (bp: number) => `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
    const lines = items.map((i) => i.kind === 'OTA_CONCENTRATION'
      ? `${i.channel} chiếm ${pct(i.bp)} doanh thu phòng ${MIX_WINDOW_LABEL[i.window]} (ngưỡng ${pct(i.thresholdBp)})`
      : `Trực tiếp + doanh nghiệp chỉ ${pct(i.bp)} doanh thu phòng ${MIX_WINDOW_LABEL[i.window]} (tối thiểu ${pct(i.thresholdBp)})`);
    const payload = { kind: 'channel.concentration', propertyId, businessDate: bd, severity: 'MEDIUM', title: `Phụ thuộc kênh tại ${propertyId} ngày ${fmtDate(bd)}`, items: lines, breaches: items };
    try {
      this.rt?.emit([`property:${propertyId}`], 'channel.concentration', payload);
    } catch {
      /* realtime không bắt buộc */
    }
    const url = process.env.CHANNEL_MIX_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
    if (url) await this.hooks?.enqueue('channel.concentration', url, payload).catch((e) => this.log.warn(`Không gửi được cảnh báo tỉ trọng kênh: ${(e as Error).message}`));
  }

  async scanAll() {
    const unlock = this.redis ? await this.redis.tryLock('channel-mix-scan', 10 * 60_000) : async () => undefined;
    if (!unlock) return [];
    try {
      const props = await this.prisma.property.findMany({ where: { status: { not: 'CLOSED' } }, select: { id: true, kind: true } });
      const out = [];
      for (const p of props.filter((x) => hasRooms(x.kind))) {
        try {
          out.push({ propertyId: p.id, ...(await this.run(p.id)) });
        } catch (e) {
          this.log.warn(`Không tính được tỉ trọng kênh ${p.id}: ${(e as Error).message}`);
        }
      }
      return out;
    } finally {
      await unlock();
    }
  }

  /** Bảng tỉ trọng hiện tại (tính trực tiếp), cảnh báo đang mở, lịch sử 30 ảnh chụp gần nhất mỗi cửa sổ */
  async board(propertyId: string) {
    const bd = await this.businessDate(propertyId);
    const windows: WindowMix[] = [];
    for (const w of MIX_WINDOWS) windows.push(await this.compute(propertyId, w, bd));
    const [alerts, snaps] = await Promise.all([
      this.prisma.channelConcentrationAlert.findMany({ where: { propertyId, OR: [{ status: { not: 'RESOLVED' } }, { resolvedAt: { gte: toDbDate(addDays(bd, -30)) } }] }, orderBy: [{ status: 'asc' }, { openedAt: 'desc' }], take: 100 }),
      this.prisma.channelMixSnapshot.findMany({ where: { propertyId, snapshotDate: { gte: toDbDate(addDays(bd, -90)) } }, orderBy: { snapshotDate: 'desc' }, take: 60, select: { snapshotDate: true, window: true, total: true, roomNights: true, directBp: true, topOta: true, topOtaBp: true, evaluated: true } }),
    ]);
    return {
      propertyId, businessDate: bd, thresholds: mixThresholds(),
      groups: Object.entries(MIX_GROUP_LABEL).map(([code, label]) => ({ code: code as MixGroup, label })),
      windows: windows.map((m) => ({ ...m, label: MIX_WINDOW_LABEL[m.window], rows: m.rows.map((r) => ({ ...r, groupLabel: MIX_GROUP_LABEL[r.group] })), breaches: m.breaches.map((b) => ({ ...b, label: MIX_BREACH_LABEL[b.kind] })) })),
      alerts: alerts.map((a) => ({ ...a, lastSeenOn: fromDbDate(a.lastSeenOn), windowLabel: MIX_WINDOW_LABEL[a.window as MixWindow] ?? a.window, kindLabel: MIX_BREACH_LABEL[a.kind as MixBreach] ?? a.kind })),
      history: snaps.map((s) => ({ ...s, snapshotDate: fromDbDate(s.snapshotDate) })),
    };
  }

  async ack(id: string, dto: MixAckDto, u: AuthUser) {
    const note = dto.note.trim();
    if (note.length < 10) throw new BadRequestException('Ghi kế hoạch xử lý ít nhất 10 ký tự');
    const a = await this.prisma.channelConcentrationAlert.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có cảnh báo');
    this.need(u, a.propertyId);
    if (a.status !== 'OPEN') throw new ConflictException('Cảnh báo đã ghi nhận hoặc đã tự đóng');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.channelConcentrationAlert.update({ where: { id }, data: { status: 'ACKNOWLEDGED', ackBy: u.username, ackAt: new Date(), ackNote: note } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'rm.channel_mix_ack', entity: 'channel_concentration_alert', entityId: id, before: { status: a.status }, after: { status: n.status, note } });
      return { ...n, lastSeenOn: fromDbDate(n.lastSeenOn) };
    });
  }
}

@Controller()
export class ChannelMixController {
  constructor(private readonly svc: ChannelMixService) {}

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Get('properties/:propertyId/channel-mix')
  board(@Param('propertyId') pid: string) {
    return this.svc.board(pid);
  }

  @Allow(RM_ROLES, 'param:propertyId') @Perm('RM.CHANNEL') @Post('properties/:propertyId/channel-mix/run')
  run(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.run(pid, u.username);
  }

  @Allow(RM_ROLES, 'any') @Perm('RM.CHANNEL') @Post('channel-concentration-alerts/:id/ack')
  ack(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MixAckDto, @CurrentUser() u: AuthUser) {
    return this.svc.ack(id, dto, u);
  }
}
