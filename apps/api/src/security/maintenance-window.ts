import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsISO8601, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Role } from '@lc/db';
import { MAINTENANCE_MAX_MINUTES, MAINTENANCE_NOTICE_MINUTES, maintenancePhase, type MaintenancePhase } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { MaintenanceState } from '../common/maintenance-state';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export class ScheduleMaintenanceDto {
  @IsISO8601({ strict: true }) startsAt!: string;
  @Type(() => Number) @IsInt() @Min(5) @Max(MAINTENANCE_MAX_MINUTES) durationMinutes!: number;
  @IsString() @MinLength(10, { message: 'Nội dung thông báo ít nhất 10 ký tự (làm gì, ảnh hưởng gì)' }) @MaxLength(300) message!: string;
  @IsOptional() @IsBoolean() urgent?: boolean;
  @IsOptional() @IsString() @MaxLength(300) urgentReason?: string;
}
export class CancelMaintenanceDto {
  @IsString() @MinLength(10, { message: 'Ghi lý do huỷ ít nhất 10 ký tự' }) @MaxLength(300) reason!: string;
}
export class ExtendMaintenanceDto {
  @Type(() => Number) @IsInt() @Min(5) @Max(240) minutes!: number;
}

type WindowRow = { id: string; startsAt: Date; endsAt: Date; message: string; urgent: boolean; endedAt: Date | null; cancelledAt: Date | null };
const ALL_ROLES: Role[] = [Role.MANAGER, Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.HOUSEKEEPING, Role.FNB, Role.SPA, Role.SALES, Role.STOREKEEPER, Role.HR, Role.VIEWER];

/**
 * Phase 145: lịch bảo trì. Quản trị (hoặc chức danh cấp chuỗi có SYS.MAINTENANCE) lên lịch tối thiểu 30 phút trước;
 * từ T-30 mọi phiên hiện băng đếm ngược; trong cửa sổ chỉ xem được (AuthGuard trả 503 MAINTENANCE_READ_ONLY cho thao tác ghi).
 * Khẩn cấp (khôi phục dữ liệu…) thì bắt đầu ngay, bắt buộc ghi lý do. Kết thúc sớm, gia hạn, huỷ đều ghi nhật ký.
 */
@Injectable()
export class MaintenanceWindowService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Maintenance');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly state: MaintenanceState,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick().catch((e) => this.log.error(e)), 60_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Lên lịch / điều khiển: quản trị, hoặc tài khoản cấp chuỗi có quyền (quyền gắn cơ sở không đủ vì ảnh hưởng mọi cơ sở) */
  private need(u: AuthUser) {
    if (u.apiKeyId) throw new ForbiddenException('Khoá API không điều khiển bảo trì');
    const admin = u.roles.some((r) => r.role === Role.ADMIN);
    const chain = u.roles.some((r) => r.propertyId === null) && hasPerm(u, 'SYS.MAINTENANCE', null);
    if (!admin && !chain) throw new ForbiddenException('Chỉ quản trị hệ thống hoặc tài khoản cấp chuỗi có quyền SYS.MAINTENANCE lên lịch bảo trì');
  }

  private view(w: WindowRow, now = new Date()) {
    return { ...w, phase: maintenancePhase(w, now) as MaintenancePhase };
  }

  /** Băng thông báo cho mọi phiên: đang bảo trì, hoặc sắp bảo trì trong 30 phút */
  async status() {
    const now = new Date();
    const rows = await this.prisma.maintenanceWindow.findMany({
      where: { cancelledAt: null, endedAt: null, endsAt: { gt: now }, startsAt: { lte: new Date(now.getTime() + 24 * 3600_000) } },
      orderBy: { startsAt: 'asc' }, take: 3,
      select: { id: true, startsAt: true, endsAt: true, message: true, urgent: true, endedAt: true, cancelledAt: true },
    });
    const views = rows.map((w) => this.view(w, now));
    const banner = views.find((w) => w.phase === 'ACTIVE') ?? views.find((w) => w.phase === 'COUNTDOWN') ?? null;
    return { now, readOnly: banner?.phase === 'ACTIVE', banner, next: views.find((w) => w.phase === 'SCHEDULED') ?? null, noticeMinutes: MAINTENANCE_NOTICE_MINUTES };
  }

  async list() {
    const rows = await this.prisma.maintenanceWindow.findMany({ orderBy: { startsAt: 'desc' }, take: 30 });
    const now = new Date();
    return rows.map((w) => ({ ...w, phase: maintenancePhase(w, now) }));
  }

  private async overlapping(startsAt: Date, endsAt: Date, exceptId?: string) {
    return this.prisma.maintenanceWindow.findFirst({
      where: { id: exceptId ? { not: exceptId } : undefined, cancelledAt: null, endedAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      select: { id: true, startsAt: true, endsAt: true },
    });
  }

  async schedule(dto: ScheduleMaintenanceDto, u: AuthUser) {
    this.need(u);
    const now = new Date();
    const startsAt = new Date(dto.startsAt);
    if (Number.isNaN(startsAt.getTime())) throw new BadRequestException('Giờ bắt đầu không hợp lệ');
    const urgent = dto.urgent === true;
    if (urgent) {
      if ((dto.urgentReason ?? '').trim().length < 10) throw new BadRequestException('Bảo trì khẩn cấp (không báo trước 30 phút) phải ghi lý do ít nhất 10 ký tự');
      if (startsAt.getTime() < now.getTime() - 60_000) throw new BadRequestException('Giờ bắt đầu đã qua');
    } else if (startsAt.getTime() < now.getTime() + MAINTENANCE_NOTICE_MINUTES * 60_000 - 60_000) {
      throw new BadRequestException(`Bảo trì phải báo trước ít nhất ${MAINTENANCE_NOTICE_MINUTES} phút (hoặc chọn khẩn cấp và ghi lý do)`);
    }
    const start = urgent && startsAt < now ? now : startsAt;
    const endsAt = new Date(start.getTime() + dto.durationMinutes * 60_000);
    const clash = await this.overlapping(start, endsAt);
    if (clash) throw new ConflictException({ code: 'MAINTENANCE_OVERLAP', message: 'Trùng giờ với một lịch bảo trì khác chưa kết thúc' });
    const w = await this.prisma.$transaction(async (tx) => {
      const row = await tx.maintenanceWindow.create({
        data: { startsAt: start, endsAt, message: dto.message.trim(), urgent, urgentReason: urgent ? dto.urgentReason!.trim() : null, createdBy: u.username, ...(urgent ? { announcedAt: now } : {}) },
      });
      await this.audit.log(tx, { actor: u.username, action: 'maintenance.schedule', entity: 'maintenance_window', entityId: row.id, after: { startsAt: start, endsAt, urgent, urgentReason: row.urgentReason, message: row.message }, sensitive: true });
      return row;
    });
    this.state.invalidate();
    await this.broadcast('SCHEDULED', w);
    return this.view(w);
  }

  private async load(id: string) {
    const w = await this.prisma.maintenanceWindow.findUnique({ where: { id } });
    if (!w) throw new NotFoundException('Không có lịch bảo trì này');
    return w;
  }

  async end(id: string, u: AuthUser) {
    this.need(u);
    const w = await this.load(id);
    if (maintenancePhase(w, new Date()) !== 'ACTIVE') throw new ConflictException({ code: 'MAINTENANCE_STATE', message: 'Chỉ kết thúc được lịch đang bảo trì (lịch chưa bắt đầu thì huỷ)' });
    const out = await this.prisma.$transaction(async (tx) => {
      const row = await tx.maintenanceWindow.update({ where: { id }, data: { endedAt: new Date(), endedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'maintenance.end', entity: 'maintenance_window', entityId: id, before: { endsAt: w.endsAt }, after: { endedAt: row.endedAt }, sensitive: true });
      return row;
    });
    this.state.invalidate();
    await this.broadcast('ENDED', out);
    return this.view(out);
  }

  async cancel(id: string, dto: CancelMaintenanceDto, u: AuthUser) {
    this.need(u);
    const w = await this.load(id);
    const phase = maintenancePhase(w, new Date());
    if (phase !== 'SCHEDULED' && phase !== 'COUNTDOWN') throw new ConflictException({ code: 'MAINTENANCE_STATE', message: 'Chỉ huỷ được lịch chưa bắt đầu (đang bảo trì thì bấm kết thúc)' });
    const out = await this.prisma.$transaction(async (tx) => {
      const row = await tx.maintenanceWindow.update({ where: { id }, data: { cancelledAt: new Date(), cancelledBy: u.username, cancelReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, action: 'maintenance.cancel', entity: 'maintenance_window', entityId: id, after: { reason: row.cancelReason }, sensitive: true });
      return row;
    });
    this.state.invalidate();
    await this.broadcast('CANCELLED', out);
    return this.view(out);
  }

  async extend(id: string, dto: ExtendMaintenanceDto, u: AuthUser) {
    this.need(u);
    const w = await this.load(id);
    const phase = maintenancePhase(w, new Date());
    if (phase !== 'ACTIVE' && phase !== 'COUNTDOWN') throw new ConflictException({ code: 'MAINTENANCE_STATE', message: 'Chỉ gia hạn lịch sắp hoặc đang bảo trì' });
    const endsAt = new Date(w.endsAt.getTime() + dto.minutes * 60_000);
    if (endsAt.getTime() - w.startsAt.getTime() > MAINTENANCE_MAX_MINUTES * 60_000) throw new BadRequestException(`Một lần bảo trì tối đa ${MAINTENANCE_MAX_MINUTES / 60} giờ`);
    if (await this.overlapping(w.startsAt, endsAt, id)) throw new ConflictException({ code: 'MAINTENANCE_OVERLAP', message: 'Gia hạn trùng giờ với lịch bảo trì sau' });
    const out = await this.prisma.$transaction(async (tx) => {
      const row = await tx.maintenanceWindow.update({ where: { id }, data: { endsAt, extendedCount: { increment: 1 } } });
      await this.audit.log(tx, { actor: u.username, action: 'maintenance.extend', entity: 'maintenance_window', entityId: id, before: { endsAt: w.endsAt }, after: { endsAt }, sensitive: true });
      return row;
    });
    this.state.invalidate();
    await this.broadcast('EXTENDED', out);
    return this.view(out);
  }

  /** Mỗi phút: tới T-30 thì báo đếm ngược, tới giờ thì báo bắt đầu (mỗi mốc một lần) */
  async tick(now = new Date()) {
    const soon = new Date(now.getTime() + MAINTENANCE_NOTICE_MINUTES * 60_000);
    const due = await this.prisma.maintenanceWindow.findMany({ where: { cancelledAt: null, endedAt: null, endsAt: { gt: now }, startsAt: { lte: soon }, OR: [{ announcedAt: null }, { startNotifiedAt: null }] } });
    let sent = 0;
    for (const w of due) {
      const started = w.startsAt <= now;
      if (started && !w.startNotifiedAt) {
        const row = await this.prisma.maintenanceWindow.update({ where: { id: w.id }, data: { startNotifiedAt: now, announcedAt: w.announcedAt ?? now } });
        this.state.invalidate();
        await this.broadcast('ACTIVE', row);
        sent++;
      } else if (!started && !w.announcedAt) {
        const row = await this.prisma.maintenanceWindow.update({ where: { id: w.id }, data: { announcedAt: now } });
        await this.broadcast('COUNTDOWN', row);
        sent++;
      }
    }
    return { sent };
  }

  /** Phát tới mọi màn hình đang nghe theo cơ sở (sơ đồ phòng, quầy lễ tân…); trang nào cũng tự hỏi lại mỗi phút */
  private async broadcast(kind: string, w: WindowRow) {
    if (!this.rt) return;
    const props = await this.prisma.property.findMany({ select: { id: true } });
    this.rt.emit(props.map((p) => `property:${p.id}`), 'system.maintenance', { kind, id: w.id, startsAt: w.startsAt, endsAt: w.endsAt, message: w.message });
  }
}

@Controller('system/maintenance')
export class MaintenanceWindowController {
  constructor(private readonly svc: MaintenanceWindowService) {}

  /** Mọi tài khoản đăng nhập: băng thông báo bảo trì */
  @Allow(ALL_ROLES, 'any')
  @Get('status')
  status() {
    return this.svc.status();
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.MAINTENANCE')
  @Get()
  list() {
    return this.svc.list();
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.MAINTENANCE')
  @Post()
  schedule(@Body() dto: ScheduleMaintenanceDto, @CurrentUser() u: AuthUser) {
    return this.svc.schedule(dto, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.MAINTENANCE')
  @Post(':id/end')
  @HttpCode(200)
  end(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.end(id, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.MAINTENANCE')
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelMaintenanceDto, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(id, dto, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.MAINTENANCE')
  @Post(':id/extend')
  @HttpCode(200)
  extend(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExtendMaintenanceDto, @CurrentUser() u: AuthUser) {
    return this.svc.extend(id, dto, u);
  }
}
