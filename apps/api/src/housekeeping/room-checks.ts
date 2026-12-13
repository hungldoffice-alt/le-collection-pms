/// <reference types="multer" />
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { HkPrecleanMode, MediaCategory, MediaStatus, Prisma, ReservationStatus, Role, WorkOrderKind, WorkOrderStatus } from '@lc/db';
import {
  defectWorkOrderPriority,
  defectWorkOrderTitle,
  fromDbDate,
  HK_MAX_MEDIA,
  HK_MAX_VIDEOS,
  HK_MEDIA_ATTACH_HOURS,
  HK_PRECLEAN_MODES,
  HK_VIDEO_RETENTION_DEFAULT_DAYS,
  HK_VIDEO_RETENTION_MAX_DAYS,
  HK_VIDEO_RETENTION_MIN_DAYS,
  isVideoMime,
  ROOM_DEFECT_CATEGORIES,
  ROOM_DEFECT_SEVERITIES,
  ROOM_DEFECT_SEVERITY_LABEL,
  videoPurgeDue,
  type RoomDefectCategory,
  type RoomDefectSeverity,
} from '@lc/shared';
import { VoiceAnnouncer } from '../announcements/voice-announcer.service';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { mediaColdRoot, mediaMaxBytes, mediaVideoMaxBytes, removeCold, removeHot } from '../media/media-storage';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

/**
 * 13/12/2026: buồng phòng chụp ảnh, quay video kiểm tra phòng trước khi dọn và báo lỗi phòng bằng ảnh.
 * - Ảnh, video chụp thẳng trên trang (camera của điện thoại), tải lên ngay, lưu riêng tư (HK_CHECK / ROOM_DEFECT, niêm phong:
 *   chỉ mở qua màn hình này, có quyền, ghi nhật ký). Điện thoại không phải giữ ảnh.
 * - Kiểm tra phòng (room_checks) và lỗi phòng (room_defects) chỉ ghi thêm (trigger CSDL). Mỗi lỗi phòng mở một phiếu kỹ thuật.
 * - Cơ sở chọn kiểm tra trước khi dọn: Tắt / Tuỳ chọn / Bắt buộc với phòng khách vừa trả (chặn Bắt đầu dọn khi chưa kiểm).
 * - Video tự xoá sau số ngày giữ (trừ khi lỗi phòng còn đang sửa); ảnh, video tải lên mà không dùng quá 48 giờ cũng xoá.
 */

const HK_ROLES = [Role.HOUSEKEEPING, Role.MANAGER];
const MEDIA_CATS = [MediaCategory.HK_CHECK, MediaCategory.ROOM_DEFECT];
const OPEN_WO: WorkOrderStatus[] = [WorkOrderStatus.OPEN, WorkOrderStatus.IN_PROGRESS];
const ORPHAN_HOURS = 48;
type Tx = Prisma.TransactionClient;

export class HkMediaQuery {
  @IsUUID() roomId: string;
  @IsIn(['CHECK', 'DEFECT']) kind: 'CHECK' | 'DEFECT';
}

export class DefectInput {
  @IsIn(ROOM_DEFECT_CATEGORIES as unknown as string[]) category: RoomDefectCategory;
  @IsIn(ROOM_DEFECT_SEVERITIES as unknown as string[]) severity: RoomDefectSeverity;
  @IsOptional() @IsString() @MaxLength(60) location?: string;
  @IsString() @MinLength(3) @MaxLength(500) note: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(HK_MAX_MEDIA) @IsUUID('all', { each: true }) mediaIds: string[];
}

export class RoomCheckDto {
  @IsUUID() roomId: string;
  @IsIn(['OK', 'ISSUES']) result: 'OK' | 'ISSUES';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(HK_MAX_MEDIA) @IsUUID('all', { each: true }) mediaIds: string[];
  /** Lỗi phòng thấy lúc kiểm: ảnh của lỗi chọn trong ảnh vừa chụp của lần kiểm này */
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => DefectInput) defects?: DefectInput[];
}

export class RoomDefectDto extends DefectInput {
  @IsUUID() roomId: string;
}

export class HkSettingDto {
  @IsIn(HK_PRECLEAN_MODES as unknown as string[]) precleanMode: HkPrecleanMode;
  @Type(() => Number) @IsInt() @Min(HK_VIDEO_RETENTION_MIN_DAYS) @Max(HK_VIDEO_RETENTION_MAX_DAYS) videoRetentionDays: number;
}

export class HistoryQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days?: number;
}

const env = (name: string, def: number, min: number, max: number) => {
  const v = Math.floor(Number(process.env[name] ?? def));
  return Number.isFinite(v) && v >= min && v <= max ? v : def;
};
/** Chu kỳ dọn video hết hạn giữ và tệp tải lên không dùng (ms, 0 = tắt) */
export const hkMediaPurgeIntervalMs = () => env('HK_MEDIA_PURGE_INTERVAL_MS', 6 * 3_600_000, 0, 7 * 86_400_000);

type DefectRow = { id: string; category: string; severity: string; location: string | null; note: string; mediaIds: string[]; workOrderId: string | null; reportedBy: string; createdAt: Date; checkId: string | null };

@Injectable()
export class RoomChecksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly voice?: VoiceAnnouncer,
  ) {}

  async settings(propertyId: string) {
    const s = await this.prisma.housekeepingSetting.findUnique({ where: { propertyId } });
    return { propertyId, precleanMode: s?.precleanMode ?? HkPrecleanMode.OPTIONAL, videoRetentionDays: s?.videoRetentionDays ?? HK_VIDEO_RETENTION_DEFAULT_DAYS, updatedBy: s?.updatedBy ?? null, updatedAt: s?.updatedAt ?? null };
  }

  async saveSettings(propertyId: string, dto: HkSettingDto, u: AuthUser) {
    const before = await this.settings(propertyId);
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.housekeepingSetting.upsert({
        where: { propertyId },
        create: { propertyId, precleanMode: dto.precleanMode, videoRetentionDays: dto.videoRetentionDays, updatedBy: u.username },
        update: { precleanMode: dto.precleanMode, videoRetentionDays: dto.videoRetentionDays, updatedBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hk.roomcheck_settings', entity: 'housekeeping_setting', entityId: propertyId, before: { precleanMode: before.precleanMode, videoRetentionDays: before.videoRetentionDays }, after: { precleanMode: s.precleanMode, videoRetentionDays: s.videoRetentionDays } });
      return { propertyId, precleanMode: s.precleanMode, videoRetentionDays: s.videoRetentionDays, updatedBy: s.updatedBy, updatedAt: s.updatedAt };
    });
  }

  /** Tải một ảnh / video lên ngay khi chụp (chưa gắn vào lần kiểm nào; quá 48 giờ không dùng thì tự xoá) */
  async upload(propertyId: string, q: HkMediaQuery, file: { buffer: Buffer; originalname?: string } | undefined, u: AuthUser) {
    const room = await this.prisma.room.findFirst({ where: { id: q.roomId, propertyId }, select: { number: true } });
    if (!room) throw new NotFoundException('Không có phòng này ở cơ sở');
    const m = await this.media.store(propertyId, file, { category: q.kind === 'DEFECT' ? 'ROOM_DEFECT' : 'HK_CHECK', title: `Phòng ${room.number}`, status: MediaStatus.APPROVED }, u);
    return { id: m.id, mime: m.mime, video: isVideoMime(m.mime), hasThumb: m.hasThumb, sizeBytes: m.sizeBytes };
  }

  /**
   * Kiểm ảnh, video đính kèm: của cơ sở, đúng loại, do chính người gửi chụp trong HK_MEDIA_ATTACH_HOURS giờ, tối đa
   * HK_MAX_VIDEOS video, chưa dùng cho lần kiểm (hoặc lỗi phòng) khác. Khoá dòng để hai lần gửi cùng lúc không dùng chung ảnh.
   */
  private async claim(tx: Tx, propertyId: string, ids: string[], u: AuthUser, use: 'check' | 'defect', cats: MediaCategory[]) {
    const uniq = [...new Set(ids)];
    if (uniq.length !== ids.length) throw new BadRequestException('Ảnh bị chọn trùng');
    await tx.$queryRaw`SELECT id FROM media_assets WHERE id = ANY(${uniq}::uuid[]) FOR UPDATE`;
    const rows = await tx.mediaAsset.findMany({ where: { id: { in: uniq }, propertyId, category: { in: cats }, purgedAt: null }, select: { id: true, mime: true, uploadedBy: true, createdAt: true } });
    if (rows.length !== uniq.length) throw new BadRequestException('Có ảnh / video không hợp lệ hoặc không thuộc cơ sở này: chụp lại');
    const since = Date.now() - HK_MEDIA_ATTACH_HOURS * 3_600_000;
    for (const r of rows) {
      if (r.uploadedBy !== u.username) throw new BadRequestException('Chỉ đính kèm ảnh, video do chính bạn chụp');
      if (r.createdAt.getTime() < since) throw new BadRequestException(`Ảnh, video chụp quá ${HK_MEDIA_ATTACH_HOURS} giờ: chụp lại`);
    }
    if (rows.filter((r) => isVideoMime(r.mime)).length > HK_MAX_VIDEOS) throw new BadRequestException(`Tối đa ${HK_MAX_VIDEOS} video mỗi lần`);
    const used = use === 'check' ? await tx.roomCheck.findFirst({ where: { mediaIds: { hasSome: uniq } }, select: { id: true } }) : await tx.roomDefect.findFirst({ where: { mediaIds: { hasSome: uniq } }, select: { id: true } });
    if (used) throw new ConflictException(use === 'check' ? 'Ảnh này đã dùng cho một lần kiểm tra khác' : 'Ảnh này đã dùng cho một lỗi phòng khác');
    return rows;
  }

  private async room(tx: Tx, propertyId: string, roomId: string) {
    const room = await tx.room.findFirst({ where: { id: roomId, propertyId }, select: { id: true, number: true } });
    if (!room) throw new NotFoundException('Không có phòng này ở cơ sở');
    return room;
  }

  /** Mở phiếu kỹ thuật (sửa chữa) và ghi lỗi phòng gắn phiếu */
  private async openDefect(tx: Tx, propertyId: string, room: { id: string; number: string }, d: DefectInput, media: { id: string; mime: string }[], checkId: string | null, u: AuthUser) {
    const videos = media.filter((m) => d.mediaIds.includes(m.id) && isVideoMime(m.mime)).length;
    const photos = d.mediaIds.length - videos;
    const wo = await tx.workOrder.create({
      data: {
        propertyId,
        kind: WorkOrderKind.CORRECTIVE,
        priority: defectWorkOrderPriority(d.severity),
        title: defectWorkOrderTitle(room.number, d.category, d.note),
        description: [
          `Buồng phòng báo lỗi phòng ${room.number}`,
          d.location?.trim() ? `vị trí: ${d.location.trim()}` : null,
          `mức: ${ROOM_DEFECT_SEVERITY_LABEL[d.severity]}`,
          `${photos} ảnh${videos ? `, ${videos} video` : ''} (xem ở Buồng phòng, lịch sử phòng ${room.number})`,
        ].filter(Boolean).join('; '),
        openedBy: u.username,
      },
    });
    const def = await tx.roomDefect.create({
      data: { propertyId, roomId: room.id, checkId, category: d.category, severity: d.severity, location: d.location?.trim() || null, note: d.note.trim(), mediaIds: d.mediaIds, workOrderId: wo.id, reportedBy: u.username },
    });
    return { defect: def, workOrder: wo };
  }

  /** Đặt phòng gắn với lần kiểm: khách vừa trả hôm nay hoặc đang ở (để đối chiếu khi khiếu nại, tính phí hư hỏng) */
  private async reservationFor(tx: Tx, roomId: string, businessDate: Date) {
    const rr = await tx.reservationRoom.findFirst({
      where: { roomId, reservation: { status: { in: [ReservationStatus.CHECKED_OUT, ReservationStatus.CHECKED_IN] }, checkIn: { lte: businessDate }, checkOut: { gte: businessDate } } },
      orderBy: { reservation: { checkOut: 'asc' } },
      select: { reservationId: true },
    });
    return rr?.reservationId ?? null;
  }

  async createCheck(propertyId: string, dto: RoomCheckDto, u: AuthUser) {
    const defects = dto.defects ?? [];
    if (defects.length && dto.result !== 'ISSUES') throw new BadRequestException('Có lỗi phòng thì chọn kết quả "Có vấn đề"');
    if (dto.result === 'ISSUES' && !defects.length && (dto.note ?? '').trim().length < 3) throw new BadRequestException('Ghi vấn đề thấy trong phòng hoặc báo lỗi phòng');
    for (const d of defects) if (d.mediaIds.some((id) => !dto.mediaIds.includes(id))) throw new BadRequestException('Ảnh của lỗi phòng phải chọn trong ảnh vừa chụp');
    const out = await this.prisma.$transaction(async (tx) => {
      const room = await this.room(tx, propertyId, dto.roomId);
      const media = await this.claim(tx, propertyId, dto.mediaIds, u, 'check', [MediaCategory.HK_CHECK]);
      const prop = await tx.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
      const check = await tx.roomCheck.create({
        data: { propertyId, roomId: room.id, reservationId: await this.reservationFor(tx, room.id, prop.businessDate), businessDate: prop.businessDate, result: dto.result, note: dto.note?.trim() || null, mediaIds: dto.mediaIds, checkedBy: u.username, checkedByName: u.fullName || null },
      });
      const opened = [];
      for (const d of defects) opened.push(await this.openDefect(tx, propertyId, room, d, media, check.id, u));
      const videos = media.filter((m) => isVideoMime(m.mime)).length;
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hk.room_check', entity: 'room', entityId: room.id, after: { checkId: check.id, room: room.number, result: dto.result, photos: media.length - videos, videos, defects: opened.map((o) => ({ id: o.defect.id, category: o.defect.category, severity: o.defect.severity, workOrderId: o.workOrder.id })), reservationId: check.reservationId } });
      return { room, check, opened };
    });
    this.rt?.emit([`property:${propertyId}`], 'hk.room_check', { roomId: out.room.id, number: out.room.number, result: out.check.result, defects: out.opened.length, by: u.fullName });
    for (const o of out.opened) void this.voice?.workOrder(o.workOrder);
    return { id: out.check.id, roomId: out.room.id, result: out.check.result, createdAt: out.check.createdAt, defects: out.opened.map((o) => ({ id: o.defect.id, workOrderId: o.workOrder.id, title: o.workOrder.title, priority: o.workOrder.priority })) };
  }

  async createDefect(propertyId: string, dto: RoomDefectDto, u: AuthUser) {
    const out = await this.prisma.$transaction(async (tx) => {
      const room = await this.room(tx, propertyId, dto.roomId);
      const media = await this.claim(tx, propertyId, dto.mediaIds, u, 'defect', MEDIA_CATS);
      const o = await this.openDefect(tx, propertyId, room, dto, media, null, u);
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'hk.room_defect', entity: 'room', entityId: room.id, after: { defectId: o.defect.id, room: room.number, category: dto.category, severity: dto.severity, media: dto.mediaIds.length, workOrderId: o.workOrder.id } });
      return { room, ...o };
    });
    this.rt?.emit([`property:${propertyId}`], 'hk.room_defect', { roomId: out.room.id, number: out.room.number, severity: out.defect.severity, title: out.workOrder.title, by: u.fullName });
    void this.voice?.workOrder(out.workOrder);
    return { id: out.defect.id, roomId: out.room.id, workOrderId: out.workOrder.id, title: out.workOrder.title, priority: out.workOrder.priority };
  }

  /** Lịch sử kiểm tra, lỗi phòng của một phòng (kèm lỗi còn đang sửa dù đã cũ) */
  async history(propertyId: string, roomId: string, days = 30) {
    const room = await this.prisma.room.findFirst({ where: { id: roomId, propertyId }, select: { id: true, number: true } });
    if (!room) throw new NotFoundException('Không có phòng này ở cơ sở');
    const since = new Date(Date.now() - days * 86_400_000);
    const checks = await this.prisma.roomCheck.findMany({ where: { propertyId, roomId, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 60 });
    const defects: (DefectRow & { workOrder: { id: string; status: WorkOrderStatus; doneAt: Date | null; doneBy: string | null; resultNote: string | null } | null })[] = await this.prisma.roomDefect.findMany({
      where: { propertyId, roomId, OR: [{ createdAt: { gte: since } }, { workOrder: { status: { in: OPEN_WO } } }] },
      include: { workOrder: { select: { id: true, status: true, doneAt: true, doneBy: true, resultNote: true } } },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
    const ids = [...new Set([...checks.flatMap((c) => c.mediaIds), ...defects.flatMap((d) => d.mediaIds)])];
    const media = new Map((await this.prisma.mediaAsset.findMany({ where: { id: { in: ids }, propertyId }, select: { id: true, mime: true, sizeBytes: true, thumbKey: true, purgedAt: true, createdAt: true } })).map((m) => [m.id, m]));
    const view = (id: string) => {
      const m = media.get(id);
      return m ? { id, video: isVideoMime(m.mime), mime: m.mime, sizeBytes: m.sizeBytes, hasThumb: !!m.thumbKey, purged: !!m.purgedAt, at: m.createdAt } : { id, video: false, mime: '', sizeBytes: 0, hasThumb: false, purged: true, at: null };
    };
    const settings = await this.settings(propertyId);
    return {
      room,
      videoRetentionDays: settings.videoRetentionDays,
      checks: checks.map((c) => ({ id: c.id, businessDate: fromDbDate(c.businessDate), result: c.result, note: c.note, checkedBy: c.checkedByName ?? c.checkedBy, createdAt: c.createdAt, reservationId: c.reservationId, media: c.mediaIds.map(view) })),
      defects: defects.map((d) => ({ id: d.id, checkId: d.checkId, category: d.category, severity: d.severity, location: d.location, note: d.note, reportedBy: d.reportedBy, createdAt: d.createdAt, workOrder: d.workOrder, open: !!d.workOrder && OPEN_WO.includes(d.workOrder.status), media: d.mediaIds.map(view) })),
    };
  }

  /** Tệp ảnh / video (niêm phong): chỉ loại kiểm tra phòng, lỗi phòng; ghi nhật ký mỗi lần mở bản gốc */
  async file(propertyId: string, id: string, u: AuthUser, thumb: boolean, range?: string) {
    const m = await this.prisma.mediaAsset.findFirst({ where: { id, propertyId, category: { in: MEDIA_CATS } }, select: { id: true, category: true } });
    if (!m) throw new NotFoundException('Không tìm thấy ảnh');
    const f = await this.media.sealedFile(propertyId, id, thumb);
    // video phát bằng nhiều yêu cầu Range: chỉ ghi nhật ký lần đầu (từ byte 0)
    if (!thumb && (!range || /^bytes=0-/.test(range))) await this.audit.log(this.prisma, { actor: u.username, propertyId, action: 'hk.media_view', entity: 'media_asset', entityId: id, after: { category: m.category, intact: f.sha256 === f.storedSha256 } });
    return f;
  }

  /** Cho bảng buồng phòng: phòng vừa trả đã kiểm từ lúc trả chưa, số lỗi phòng còn đang sửa */
  async boardInfo(propertyId: string, rooms: { id: string; turnoverAt: Date | null }[]) {
    const s = await this.settings(propertyId);
    const turn = rooms.filter((r) => r.turnoverAt);
    const min = turn.reduce<Date | null>((a, r) => (!a || r.turnoverAt! < a ? r.turnoverAt : a), null);
    const checks = min ? await this.prisma.roomCheck.findMany({ where: { propertyId, roomId: { in: turn.map((r) => r.id) }, createdAt: { gte: min } }, select: { roomId: true, createdAt: true } }) : [];
    const checked = new Set(turn.filter((r) => checks.some((c) => c.roomId === r.id && c.createdAt >= r.turnoverAt!)).map((r) => r.id));
    const open = await this.prisma.roomDefect.groupBy({ by: ['roomId'], where: { propertyId, workOrder: { status: { in: OPEN_WO } } }, _count: { _all: true } });
    return { mode: s.precleanMode, checked, defects: new Map(open.map((o) => [o.roomId, o._count._all])) };
  }

  /** Bắt buộc kiểm trước khi dọn mà chưa kiểm từ lúc khách trả: trả true để chặn Bắt đầu dọn */
  async precleanMissing(tx: Tx, propertyId: string, roomId: string, turnoverAt: Date) {
    const s = await tx.housekeepingSetting.findUnique({ where: { propertyId }, select: { precleanMode: true } });
    if (s?.precleanMode !== HkPrecleanMode.REQUIRED) return false;
    return !(await tx.roomCheck.findFirst({ where: { roomId, createdAt: { gte: turnoverAt } }, select: { id: true } }));
  }
}

/**
 * Dọn tệp: video quá số ngày giữ của cơ sở (trừ video gắn lỗi phòng còn đang sửa), và ảnh / video tải lên mà không gắn vào
 * lần kiểm hay lỗi phòng nào sau 48 giờ. Dòng media_assets giữ lại (purged_at) để lịch sử biết từng có tệp.
 */
@Injectable()
export class HkMediaPurgeService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('HkMediaPurge');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = hkMediaPurgeIntervalMs();
    if (every > 0) {
      this.timer = setInterval(() => void this.run().catch((e) => this.log.error(e)), every);
      this.timer.unref();
      this.log.log(`Dọn video kiểm tra phòng hết hạn giữ mỗi ${Math.round(every / 3_600_000)} giờ`);
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async remove(m: { storageKey: string; thumbKey: string | null; tier: string }) {
    if (m.tier === 'COLD' && mediaColdRoot()) await removeCold(m.storageKey);
    await removeHot(m.storageKey);
    if (m.thumbKey) await removeHot(m.thumbKey);
  }

  async run(now = new Date()) {
    const select = { id: true, propertyId: true, mime: true, createdAt: true, storageKey: true, thumbKey: true, tier: true } as const;
    const minAge = new Date(now.getTime() - Math.min(HK_VIDEO_RETENTION_MIN_DAYS * 24, ORPHAN_HOURS) * 3_600_000);
    const cands = await this.prisma.mediaAsset.findMany({ where: { category: { in: MEDIA_CATS }, purgedAt: null, createdAt: { lte: minAge } }, select, orderBy: { createdAt: 'asc' }, take: 1000 });
    if (!cands.length) return { videos: 0, orphans: 0 };
    const ids = cands.map((c) => c.id);
    const checks = await this.prisma.roomCheck.findMany({ where: { mediaIds: { hasSome: ids } }, select: { mediaIds: true } });
    const defects = await this.prisma.roomDefect.findMany({ where: { mediaIds: { hasSome: ids } }, select: { mediaIds: true, workOrder: { select: { status: true } } } });
    const used = new Set([...checks.flatMap((c) => c.mediaIds), ...defects.flatMap((d) => d.mediaIds)]);
    const openDefect = new Set(defects.filter((d) => d.workOrder && OPEN_WO.includes(d.workOrder.status)).flatMap((d) => d.mediaIds));
    const props = [...new Set(cands.map((c) => c.propertyId).filter((p): p is string => !!p))];
    const keep = new Map((await this.prisma.housekeepingSetting.findMany({ where: { propertyId: { in: props } }, select: { propertyId: true, videoRetentionDays: true } })).map((s) => [s.propertyId, s.videoRetentionDays]));
    const orphanBefore = now.getTime() - ORPHAN_HOURS * 3_600_000;
    const done = { videos: 0, orphans: 0 };
    const byProp = new Map<string, { videos: number; orphans: number }>();
    for (const m of cands) {
      const orphan = !used.has(m.id) && m.createdAt.getTime() <= orphanBefore;
      const due = used.has(m.id) && videoPurgeDue({ createdAt: m.createdAt, mime: m.mime, openDefect: openDefect.has(m.id) }, keep.get(m.propertyId ?? '') ?? HK_VIDEO_RETENTION_DEFAULT_DAYS, now);
      if (!orphan && !due) continue;
      try {
        await this.remove(m);
      } catch (e) {
        this.log.warn(`Không xoá được tệp ${m.id}: ${(e as Error).message}`);
        continue;
      }
      const r = await this.prisma.mediaAsset.updateMany({ where: { id: m.id, purgedAt: null }, data: { purgedAt: now, ...(orphan ? { status: MediaStatus.ARCHIVED } : {}) } });
      if (!r.count) continue;
      const k = orphan ? 'orphans' : 'videos';
      done[k]++;
      const p = byProp.get(m.propertyId ?? '') ?? { videos: 0, orphans: 0 };
      p[k]++;
      byProp.set(m.propertyId ?? '', p);
    }
    for (const [propertyId, c] of byProp) await this.audit.log(this.prisma, { actor: 'system', propertyId: propertyId || undefined, action: 'hk.media_purge', entity: 'media_asset', entityId: propertyId || 'none', after: c });
    if (done.videos || done.orphans) this.log.log(`Đã xoá ${done.videos} video hết hạn giữ, ${done.orphans} tệp tải lên không dùng`);
    return done;
  }
}

/** Phát video cần trả từng đoạn (Range), nhất là Safari trên iPhone */
function sendFile(req: Request, res: Response, f: { data: Buffer; mime: string; filename: string }) {
  res.setHeader('Content-Type', f.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${f.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; frame-ancestors 'self'");
  const total = f.data.length;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? '').trim());
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
    if (start >= total || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`);
      return res.end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    return res.end(f.data.subarray(start, end + 1));
  }
  res.setHeader('Content-Length', String(total));
  return res.end(f.data);
}

const hkUpload = () => FileInterceptor('file', { limits: { fileSize: Math.max(mediaMaxBytes(), mediaVideoMaxBytes()) + 1, files: 1, fields: 10 } });

@Controller()
export class RoomChecksController {
  constructor(private readonly svc: RoomChecksService) {}

  /** Tải ảnh / video vừa chụp (từng tệp, ngay khi chụp) */
  @Allow(HK_ROLES, 'param:propertyId')
  @Perm('HK.ROOMCHECK')
  @Post('properties/:propertyId/hk/media')
  @UseInterceptors(hkUpload())
  upload(@Param('propertyId') pid: string, @Query() q: HkMediaQuery, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.upload(pid, q, file, u);
  }

  @Allow(HK_ROLES, 'param:propertyId')
  @Perm('HK.ROOMCHECK')
  @Post('properties/:propertyId/hk/room-checks')
  check(@Param('propertyId') pid: string, @Body() dto: RoomCheckDto, @CurrentUser() u: AuthUser) {
    return this.svc.createCheck(pid, dto, u);
  }

  @Allow(HK_ROLES, 'param:propertyId')
  @Perm('HK.ROOMCHECK')
  @Post('properties/:propertyId/hk/room-defects')
  defect(@Param('propertyId') pid: string, @Body() dto: RoomDefectDto, @CurrentUser() u: AuthUser) {
    return this.svc.createDefect(pid, dto, u);
  }

  @Allow(HK_ROLES, 'param:propertyId')
  @Perm('HK.ROOMCHECK|HK.MAINT')
  @Get('properties/:propertyId/hk/rooms/:roomId/history')
  history(@Param('propertyId') pid: string, @Param('roomId', ParseUUIDPipe) roomId: string, @Query() q: HistoryQuery) {
    return this.svc.history(pid, roomId, q.days ?? 30);
  }

  @Allow(HK_ROLES, 'param:propertyId')
  @Perm('HK.ROOMCHECK|HK.MAINT')
  @Get('properties/:propertyId/hk/media/:id')
  async file(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Query('thumb') thumb: string | undefined, @CurrentUser() u: AuthUser, @Req() req: Request, @Res() res: Response) {
    const f = await this.svc.file(pid, id, u, thumb === '1', typeof req.headers.range === 'string' ? req.headers.range : undefined);
    sendFile(req, res, f);
  }

  @Allow([Role.HOUSEKEEPING, Role.MANAGER, Role.FRONT_OFFICE], 'param:propertyId')
  @Get('properties/:propertyId/hk/settings')
  settings(@Param('propertyId') pid: string) {
    return this.svc.settings(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('HK.ROOMCHECK.CONFIG')
  @Put('properties/:propertyId/hk/settings')
  @HttpCode(200)
  save(@Param('propertyId') pid: string, @Body() dto: HkSettingDto, @CurrentUser() u: AuthUser) {
    return this.svc.saveSettings(pid, dto, u);
  }
}
