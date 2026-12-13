import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers, HttpCode, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Post, Put, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { ReservationStatus, Role, WorkOrderKind, WorkOrderStatus } from '@lc/db';
import { addDays, arrivalSoon, expectedArrival, fromDbDate, LOCK_DEFAULTS, LOCK_FAULT_LABEL, lockClearError, lockFaults, lockHealth, toDbDate, type IsoDate, type LockConfig, type LockFaultKind } from '@lc/shared';
import { VoiceAnnouncer } from '../announcements/voice-announcer.service';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Public } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';

const ENG = [Role.HOUSEKEEPING, Role.MANAGER];
const VIEW = [Role.HOUSEKEEPING, Role.MANAGER, Role.FRONT_OFFICE];
const num = (v: string | undefined, d: number, lo: number, hi: number) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : d;
};
export const lockCfg = (): LockConfig => ({
  lowBatteryPct: num(process.env.LOCK_LOW_BATTERY_PCT, LOCK_DEFAULTS.lowBatteryPct, 1, 90),
  offlineMinutes: num(process.env.LOCK_OFFLINE_MINUTES, LOCK_DEFAULTS.offlineMinutes, 5, 1440),
  arrivalWindowHours: num(process.env.LOCK_ARRIVAL_WINDOW_HOURS, LOCK_DEFAULTS.arrivalWindowHours, 1, 48),
  checkInTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(process.env.LOCK_CHECKIN_TIME ?? '') ? process.env.LOCK_CHECKIN_TIME! : LOCK_DEFAULTS.checkInTime,
});

/** Phòng có lỗi khoá mất kết nối chưa được kỹ thuật xử lý xong: hệ thống không tự xếp cho khách (đặt online, danh sách chờ, nâng hạng, sao chép đặt phòng) */
export async function lockBlockedRoomIds(db: Tx | PrismaService, propertyId: string): Promise<Set<string>> {
  const rows = await db.roomLockFault.findMany({ where: { propertyId, kind: 'OFFLINE', clearedAt: null }, select: { roomId: true } });
  return new Set(rows.map((r) => r.roomId));
}

export class LockDeviceDto {
  @IsString() @Matches(/^[A-Za-z0-9:_-]{3,60}$/) deviceId!: string;
  @IsOptional() @IsString() @MaxLength(60) vendor?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class LockReadingDto {
  @IsOptional() @IsString() @MaxLength(60) deviceId?: string;
  @IsOptional() @IsString() @MaxLength(20) roomNumber?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) batteryPct?: number;
  /** giờ tín hiệu (ISO); mặc định bây giờ */
  @IsOptional() @IsString() at?: string;
}
export class LockImportDto {
  /** mỗi dòng: mã khoá hoặc số phòng, % pin, giờ tín hiệu ISO (tuỳ chọn) */
  @IsString() @MinLength(3) @MaxLength(100_000) csv!: string;
}
export class LockWebhookDto {
  @IsString() propertyId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => LockReadingDto) readings!: LockReadingDto[];
}
export class LockClearDto {
  @IsString() @MinLength(5) @MaxLength(300) note!: string;
}

type Reading = { deviceId?: string; roomNumber?: string; batteryPct?: number | null; at?: string };

/**
 * Phase 151: pin và kết nối khoá cửa thông minh. Tín hiệu đến từ webhook của hãng khoá (LOCK_TELEMETRY_TOKEN), kỹ thuật nhập tay
 * hoặc tải CSV. Quét định kỳ (LOCK_SCAN_INTERVAL_MS): pin dưới ngưỡng mở phiếu kỹ thuật ưu tiên cao; mất kết nối mở phiếu,
 * ưu tiên cao khi khách đến phòng đó trong LOCK_ARRIVAL_WINDOW_HOURS (lỗi đang mở thì nâng ưu tiên khi khách sắp đến).
 * Lỗi chỉ đóng khi kỹ thuật xác nhận và tín hiệu cuối đã ổn; phiếu kỹ thuật gắn kèm đóng theo.
 */
@Injectable()
export class LockHealthService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('LockHealth');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly voice?: VoiceAnnouncer,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = num(process.env.LOCK_SCAN_INTERVAL_MS, 5 * 60_000, 0, 86_400_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scanAll().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Danh sách phòng của cơ sở: khoá, pin, tín hiệu cuối, lỗi đang mở, khách đến tiếp theo */
  async list(propertyId: string, now = new Date()) {
    const cfg = lockCfg();
    const [rooms, prop] = await Promise.all([
      this.prisma.room.findMany({ where: { propertyId, isActive: true }, orderBy: { number: 'asc' }, select: { id: true, number: true, lock: { include: { faults: { where: { clearedAt: null }, orderBy: { openedAt: 'asc' } } } } } }),
      this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } }),
    ]);
    const arrivals = await this.arrivals(this.prisma, propertyId, fromDbDate(prop.businessDate) as IsoDate, rooms.map((r) => r.id));
    return {
      config: cfg,
      rooms: rooms.map((r) => {
        const l = r.lock;
        const a = arrivals.get(r.id) ?? null;
        return {
          roomId: r.id, number: r.number,
          lock: l ? { id: l.id, deviceId: l.deviceId, vendor: l.vendor, batteryPct: l.batteryPct, lastHeartbeatAt: l.lastHeartbeatAt, lastSource: l.lastSource, isActive: l.isActive, health: l.isActive ? lockHealth(l, now, cfg) : 'UNKNOWN' } : null,
          faults: l?.faults.map((f) => ({ id: f.id, kind: f.kind, label: LOCK_FAULT_LABEL[f.kind as LockFaultKind], priority: f.priority, openedAt: f.openedAt, escalatedAt: f.escalatedAt, workOrderId: f.workOrderId, batteryPct: f.batteryPct })) ?? [],
          blocked: !!l?.faults.some((f) => f.kind === 'OFFLINE'),
          nextArrival: a ? { reservationId: a.reservationId, code: a.code, at: a.at, soon: arrivalSoon(a.at, now, cfg) } : null,
        };
      }),
    };
  }

  /** Khách sắp đến theo phòng (đặt phòng đã xác nhận, ngày đến hôm nay hoặc ngày mai theo ngày kinh doanh) */
  private async arrivals(db: Tx | PrismaService, propertyId: string, bd: IsoDate, roomIds: string[]) {
    const cfg = lockCfg();
    const out = new Map<string, { reservationId: string; code: string; at: Date }>();
    if (!roomIds.length) return out;
    const rs = await db.reservation.findMany({
      where: { propertyId, status: ReservationStatus.CONFIRMED, checkIn: { gte: toDbDate(bd), lte: toDbDate(addDays(bd, 1)) }, rooms: { some: { roomId: { in: roomIds } } } },
      select: { id: true, code: true, checkIn: true, eta: true, rooms: { select: { roomId: true } } },
    });
    for (const r of rs) {
      const at = expectedArrival(fromDbDate(r.checkIn), r.eta, cfg);
      for (const rr of r.rooms) {
        const cur = out.get(rr.roomId);
        if (roomIds.includes(rr.roomId) && (!cur || at < cur.at)) out.set(rr.roomId, { reservationId: r.id, code: r.code, at });
      }
    }
    return out;
  }

  async upsertDevice(propertyId: string, roomId: string, dto: LockDeviceDto, u: AuthUser) {
    const room = await this.prisma.room.findFirst({ where: { id: roomId, propertyId }, select: { id: true, number: true } });
    if (!room) throw new NotFoundException('Phòng không thuộc cơ sở này');
    const deviceId = dto.deviceId.trim();
    const clash = await this.prisma.roomLock.findFirst({ where: { propertyId, deviceId, roomId: { not: roomId } }, select: { id: true } });
    if (clash) throw new ConflictException({ statusCode: 409, code: 'LOCK_DEVICE_TAKEN', message: `Mã khoá ${deviceId} đã gắn cho phòng khác` });
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.roomLock.findUnique({ where: { roomId } });
      const l = await tx.roomLock.upsert({ where: { roomId }, create: { propertyId, roomId, deviceId, vendor: dto.vendor?.trim() || null, isActive: dto.isActive ?? true, createdBy: u.username }, update: { deviceId, vendor: dto.vendor?.trim() || null, isActive: dto.isActive ?? true } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'lock.device', entity: 'room_lock', entityId: l.id, before: before ? { deviceId: before.deviceId, isActive: before.isActive } : null, after: { room: room.number, deviceId, vendor: l.vendor, isActive: l.isActive } });
      return l;
    });
  }

  /** Ghi tín hiệu (webhook / nhập tay / CSV) rồi quét lại các khoá vừa có tín hiệu */
  async ingest(propertyId: string, readings: Reading[], source: 'WEBHOOK' | 'MANUAL' | 'CSV', actor: string) {
    const locks = await this.prisma.roomLock.findMany({ where: { propertyId, isActive: true }, include: { room: { select: { number: true } } } });
    const errors: { row: number; message: string }[] = [];
    let saved = 0;
    const touched = new Set<string>();
    for (const [i, r] of readings.entries()) {
      const l = locks.find((x) => (r.deviceId && x.deviceId === r.deviceId.trim()) || (r.roomNumber && x.room.number === r.roomNumber.trim()));
      if (!l) { errors.push({ row: i + 1, message: `Không có khoá ${r.deviceId ?? r.roomNumber ?? ''}` }); continue; }
      const at = r.at ? new Date(r.at) : new Date();
      if (Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 5 * 60_000) { errors.push({ row: i + 1, message: 'Giờ tín hiệu không hợp lệ' }); continue; }
      if (r.batteryPct !== undefined && r.batteryPct !== null && (!Number.isInteger(r.batteryPct) || r.batteryPct < 0 || r.batteryPct > 100)) { errors.push({ row: i + 1, message: '% pin từ 0 đến 100' }); continue; }
      // chỉ nhận tín hiệu mới hơn tín hiệu đang có (gửi lại / thứ tự đảo không làm lùi trạng thái)
      const n = await this.prisma.roomLock.updateMany({ where: { id: l.id, OR: [{ lastHeartbeatAt: null }, { lastHeartbeatAt: { lt: at } }] }, data: { lastHeartbeatAt: at, lastSource: source, ...(r.batteryPct !== undefined && r.batteryPct !== null ? { batteryPct: r.batteryPct } : {}) } });
      if (n.count) { saved++; touched.add(l.id); }
    }
    if (source !== 'WEBHOOK') await this.audit.log(this.prisma, { actor, propertyId, action: 'lock.readings', entity: 'room_lock', entityId: propertyId, after: { source, rows: readings.length, saved, errors: errors.length } });
    const scan = touched.size ? await this.scanProperty(propertyId, new Date(), actor) : { opened: 0, escalated: 0 };
    return { saved, errors, ...scan };
  }

  parseCsv(csv: string): Reading[] {
    return csv.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(device|mã|ma|room|phòng)/i.test(l)).map((l) => {
      const [key, pct, at] = l.split(/[,;\t]/).map((x) => x.trim());
      const battery = pct === undefined || pct === '' ? undefined : Number(pct);
      return /^\d{1,5}$/.test(key) ? { roomNumber: key, batteryPct: battery, at: at || undefined } : { deviceId: key, batteryPct: battery, at: at || undefined };
    });
  }

  async webhook(token: string | undefined, dto: LockWebhookDto) {
    const want = process.env.LOCK_TELEMETRY_TOKEN ?? '';
    if (want.length < 24) throw new UnauthorizedException('Chưa bật nhận tín hiệu khoá (LOCK_TELEMETRY_TOKEN)');
    const a = Buffer.from(token ?? '');
    const b = Buffer.from(want);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException('Sai mã xác thực');
    const prop = await this.prisma.property.findUnique({ where: { id: dto.propertyId }, select: { id: true } });
    if (!prop) throw new BadRequestException('Không có cơ sở');
    return this.ingest(dto.propertyId, dto.readings, 'WEBHOOK', 'lock-webhook');
  }

  async scanAll(now = new Date()) {
    const unlock = this.redis ? await this.redis.tryLock('lock-health-scan', 120_000) : null;
    if (this.redis && !unlock) return { busy: true };
    try {
      const props = await this.prisma.roomLock.findMany({ where: { isActive: true }, distinct: ['propertyId'], select: { propertyId: true } });
      let opened = 0;
      let escalated = 0;
      for (const p of props) {
        const r = await this.scanProperty(p.propertyId, now, 'lock-scan');
        opened += r.opened;
        escalated += r.escalated;
      }
      return { opened, escalated };
    } finally {
      await unlock?.();
    }
  }

  /** Mở lỗi + phiếu kỹ thuật cho lỗi mới; nâng ưu tiên lỗi đang mở khi khách sắp đến */
  async scanProperty(propertyId: string, now = new Date(), actor = 'lock-scan') {
    const cfg = lockCfg();
    const locks = await this.prisma.roomLock.findMany({ where: { propertyId, isActive: true }, include: { room: { select: { number: true } }, faults: { where: { clearedAt: null } } } });
    if (!locks.length) return { opened: 0, escalated: 0 };
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
    const arrivals = await this.arrivals(this.prisma, propertyId, fromDbDate(prop.businessDate) as IsoDate, locks.map((l) => l.roomId));
    let opened = 0;
    let escalated = 0;
    for (const l of locks) {
      const a = arrivals.get(l.roomId);
      const soon = !!a && arrivalSoon(a.at, now, cfg);
      for (const kind of lockFaults(l, now, cfg)) {
        if (l.faults.some((f) => f.kind === kind)) continue;
        const priority = kind === 'LOW_BATTERY' || soon ? 'HIGH' : 'NORMAL';
        const title = `Khoá phòng ${l.room.number}: ${LOCK_FAULT_LABEL[kind].toLowerCase()}${kind === 'LOW_BATTERY' && l.batteryPct !== null ? ` (${l.batteryPct}%)` : ''}${soon ? `, khách đến ${a!.code}` : ''}`;
        const created = await this.prisma.$transaction(async (tx) => {
          const dup = await tx.roomLockFault.findFirst({ where: { lockId: l.id, kind, clearedAt: null }, select: { id: true } });
          if (dup) return null;
          const wo = await tx.workOrder.create({ data: { propertyId, kind: WorkOrderKind.CORRECTIVE, priority, title: title.slice(0, 200), description: kind === 'OFFLINE' ? `Khoá ${l.deviceId} không gửi tín hiệu từ ${l.lastHeartbeatAt?.toISOString() ?? '-'}. Kiểm tra pin, bộ thu phát; phòng không được tự xếp cho khách đến khi xử lý xong lỗi khoá.` : `Pin khoá ${l.deviceId} còn ${l.batteryPct}% (ngưỡng ${cfg.lowBatteryPct}%). Thay pin trước khi khách đến.`, openedBy: actor } });
          const f = await tx.roomLockFault.create({ data: { lockId: l.id, propertyId, roomId: l.roomId, kind, batteryPct: l.batteryPct, priority, workOrderId: wo.id, arrivalReservationId: soon ? a!.reservationId : null, escalatedAt: soon ? now : null } });
          await this.audit.log(tx, { actor, propertyId, action: 'lock.fault_open', entity: 'room_lock_fault', entityId: f.id, after: { room: l.room.number, kind, priority, batteryPct: l.batteryPct, workOrderId: wo.id, arrival: soon ? a!.code : null } });
          return { f, wo };
        });
        if (!created) continue;
        opened++;
        this.notify(propertyId, { faultId: created.f.id, room: l.room.number, kind, priority, arrival: soon ? a!.code : null, title });
        if (priority === 'HIGH') void this.voice?.workOrder({ propertyId, kind: WorkOrderKind.CORRECTIVE, title, assetId: null });
      }
      // lỗi đang mở: khách vừa vào cửa sổ cảnh báo → nâng ưu tiên phiếu, báo lễ tân
      for (const f of l.faults) {
        if (!soon || f.arrivalReservationId === a!.reservationId) continue;
        await this.prisma.$transaction(async (tx) => {
          await tx.roomLockFault.update({ where: { id: f.id }, data: { priority: 'HIGH', escalatedAt: now, arrivalReservationId: a!.reservationId } });
          if (f.workOrderId) await tx.workOrder.updateMany({ where: { id: f.workOrderId, status: { in: [WorkOrderStatus.OPEN, WorkOrderStatus.IN_PROGRESS] } }, data: { priority: 'HIGH' } });
          await this.audit.log(tx, { actor, propertyId, action: 'lock.fault_escalate', entity: 'room_lock_fault', entityId: f.id, before: { priority: f.priority }, after: { priority: 'HIGH', arrival: a!.code } });
        });
        escalated++;
        this.notify(propertyId, { faultId: f.id, room: l.room.number, kind: f.kind, priority: 'HIGH', arrival: a!.code, title: `Khoá phòng ${l.room.number}: ${LOCK_FAULT_LABEL[f.kind as LockFaultKind].toLowerCase()}, khách ${a!.code} sắp đến` });
      }
    }
    return { opened, escalated };
  }

  private notify(propertyId: string, p: { faultId: string; room: string; kind: string; priority: string; arrival: string | null; title: string }) {
    const { kind: faultKind, ...rest } = p;
    this.rt?.emit([`property:${propertyId}`], 'lock.fault', { kind: 'lock.fault', faultKind, propertyId, ...rest, severity: p.priority === 'HIGH' ? 'HIGH' : 'MEDIUM' });
  }

  /** Kỹ thuật xử lý xong: tín hiệu cuối phải ổn với đúng loại lỗi; phiếu kỹ thuật gắn kèm đóng theo */
  async clear(id: string, note: string, u: AuthUser, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM room_lock_faults WHERE id = ${id}::uuid FOR UPDATE`;
      const f = await tx.roomLockFault.findUnique({ where: { id }, include: { lock: { include: { room: { select: { number: true } } } } } });
      if (!f) throw new NotFoundException('Không có lỗi khoá');
      if (!can(u, ENG, f.propertyId) || !hasPerm(u, 'HK.LOCK', f.propertyId)) throw new ForbiddenException('Cần quyền khoá cửa (HK.LOCK) tại cơ sở này');
      if (f.clearedAt) throw new ConflictException({ statusCode: 409, code: 'LOCK_FAULT_CLEARED', message: 'Lỗi này đã xử lý xong' });
      const err = lockClearError(f.kind as LockFaultKind, f.lock, now, lockCfg());
      if (err) throw new ConflictException({ statusCode: 409, code: 'LOCK_STILL_FAULTY', message: err });
      await tx.roomLockFault.update({ where: { id }, data: { clearedAt: now, clearedBy: u.username, clearNote: note.trim() } });
      if (f.workOrderId) await tx.workOrder.updateMany({ where: { id: f.workOrderId, status: { in: [WorkOrderStatus.OPEN, WorkOrderStatus.IN_PROGRESS] } }, data: { status: WorkOrderStatus.DONE, doneAt: now, doneBy: u.username, resultNote: note.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: f.propertyId, action: 'lock.fault_clear', entity: 'room_lock_fault', entityId: id, after: { room: f.lock.room.number, kind: f.kind, note: note.trim(), batteryPct: f.lock.batteryPct, lastHeartbeatAt: f.lock.lastHeartbeatAt } });
      return { ok: true, room: f.lock.room.number };
    });
  }
}

@Controller()
export class LockHealthController {
  constructor(private readonly svc: LockHealthService) {}

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/locks')
  list(@Param('propertyId') pid: string) {
    return this.svc.list(pid);
  }

  @Allow(ENG, 'param:propertyId')
  @Perm('HK.LOCK')
  @Put('properties/:propertyId/locks/:roomId')
  device(@Param('propertyId') pid: string, @Param('roomId', ParseUUIDPipe) roomId: string, @Body() dto: LockDeviceDto, @CurrentUser() u: AuthUser) {
    return this.svc.upsertDevice(pid, roomId, dto, u);
  }

  /** Kỹ thuật kiểm tra tại phòng: ghi % pin, khoá đang có tín hiệu */
  @Allow(ENG, 'param:propertyId')
  @Perm('HK.LOCK')
  @Post('properties/:propertyId/locks/readings')
  @HttpCode(200)
  reading(@Param('propertyId') pid: string, @Body() dto: LockReadingDto, @CurrentUser() u: AuthUser) {
    if (!dto.deviceId && !dto.roomNumber) throw new BadRequestException('Chọn khoá hoặc số phòng');
    return this.svc.ingest(pid, [dto], 'MANUAL', u.username);
  }

  @Allow(ENG, 'param:propertyId')
  @Perm('HK.LOCK')
  @Post('properties/:propertyId/locks/import')
  @HttpCode(200)
  import(@Param('propertyId') pid: string, @Body() dto: LockImportDto, @CurrentUser() u: AuthUser) {
    const rows = this.svc.parseCsv(dto.csv);
    if (!rows.length || rows.length > 2000) throw new BadRequestException('Tệp cần từ 1 đến 2000 dòng');
    return this.svc.ingest(pid, rows, 'CSV', u.username);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('HK.LOCK')
  @Post('properties/:propertyId/locks/scan')
  @HttpCode(200)
  scan(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.scanProperty(pid, new Date(), u.username);
  }

  @Allow(ENG, 'any')
  @Perm('HK.LOCK')
  @Post('lock-faults/:id/clear')
  @HttpCode(200)
  clear(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LockClearDto, @CurrentUser() u: AuthUser) {
    return this.svc.clear(id, dto.note, u);
  }

  /** Webhook của hãng khoá: header X-Lock-Token = LOCK_TELEMETRY_TOKEN (≥ 24 ký tự); chưa đặt thì từ chối */
  @Public()
  @Post('integrations/lock-telemetry')
  @HttpCode(200)
  webhook(@Headers('x-lock-token') token: string | undefined, @Body() dto: LockWebhookDto) {
    return this.svc.webhook(token, dto);
  }
}
