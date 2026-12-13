import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { LostItemStatus, MediaStatus, Prisma, ReservationStatus, Role } from '@lc/db';
import {
  isLostHighValue, LOST_CATEGORIES, LOST_DISPOSAL_METHODS, LOST_HIGH_VALUE_DEFAULT_VND, LOST_HOLD_DAYS_DEFAULT, LOST_ID_TYPES, LOST_PHOTO_STAGES,
  lostDisposalError, lostReleaseError, type IsoDate, type LostPhotoStage,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { MediaService } from '../media/media.service';
import { mediaMaxBytes } from '../media/media-storage';
import { PrismaService, type Tx } from '../prisma/prisma.service';

/** Lễ tân, buồng phòng, quản lý: ghi sổ, xem, trả đồ thường */
export const LOST_ROLES = [Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.MANAGER];
const OPEN: LostItemStatus[] = [LostItemStatus.HELD, LostItemStatus.SEALED_IN_SAFE];
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const vnDate = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const highValueThreshold = () => (process.env.LOST_HIGH_VALUE_VND && /^\d{1,12}$/.test(process.env.LOST_HIGH_VALUE_VND) ? BigInt(process.env.LOST_HIGH_VALUE_VND) : LOST_HIGH_VALUE_DEFAULT_VND);
const holdDays = () => {
  const n = Number(process.env.LOST_HOLD_DAYS ?? LOST_HOLD_DAYS_DEFAULT);
  return Number.isInteger(n) && n >= 7 && n <= 365 ? n : LOST_HOLD_DAYS_DEFAULT;
};
/** Đồ giá trị cao chưa niêm phong sau số giờ này thì hiện cảnh báo trên sổ */
const sealHours = () => {
  const n = Number(process.env.LOST_SEAL_HOURS ?? 12);
  return Number.isFinite(n) && n > 0 && n <= 168 ? n : 12;
};

export class LostItemDto {
  @IsString() propertyId!: string;
  @IsString() @MinLength(2) @MaxLength(100) location!: string;
  @IsOptional() @IsString() @MaxLength(20) roomNumber?: string;
  @IsString() @MinLength(3) @MaxLength(500) description!: string;
  @IsOptional() @IsString() @MaxLength(100) storedAt?: string;
  @IsOptional() @IsString() @MaxLength(100) guestName?: string;
  /** Thời điểm tìm thấy; mặc định bây giờ */
  @IsOptional() @IsString() foundAt?: string;
  @IsOptional() @IsIn(LOST_CATEGORIES) category?: (typeof LOST_CATEGORIES)[number];
  @IsOptional() @Matches(/^\d{1,12}$/) estimatedValue?: string;
}
/** Cách đóng cũ (giữ cho màn hình và máy cũ): RETURNED / DISPOSED */
export class CloseLostItemDto {
  @IsIn(['RETURNED', 'DISPOSED']) status!: 'RETURNED' | 'DISPOSED';
  @IsOptional() @IsString() @MaxLength(100) returnedTo?: string;
  @IsString() @MinLength(3) @MaxLength(300) note!: string;
}
export class LostMoveDto {
  @IsString() @MinLength(2) @MaxLength(100) storedAt!: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class LostSealDto {
  @IsString() @Matches(/^[A-Za-z0-9-]{3,30}$/) sealNo!: string;
  @IsString() @MinLength(2) @MaxLength(100) storedAt!: string;
}
export class LostReasonDto {
  @IsString() @MinLength(10) @MaxLength(300) reason!: string;
}
export class LostNoteDto {
  @IsString() @MinLength(5) @MaxLength(300) note!: string;
}
export class LostReleaseDto {
  @IsIn(['RETURNED', 'SHIPPED']) outcome!: 'RETURNED' | 'SHIPPED';
  @IsString() @MinLength(2) @MaxLength(100) recipientName!: string;
  @IsOptional() @IsIn(LOST_ID_TYPES) idType?: (typeof LOST_ID_TYPES)[number];
  @IsOptional() @IsString() @MaxLength(4) idLast4?: string;
  @IsOptional() @IsString() @MaxLength(60) carrier?: string;
  @IsOptional() @IsString() @MaxLength(40) trackingNo?: string;
  @IsString() @MinLength(3) @MaxLength(300) note!: string;
}
export class LostDisposeDto {
  @IsIn(LOST_DISPOSAL_METHODS) method!: (typeof LOST_DISPOSAL_METHODS)[number];
  @IsOptional() @IsString() @MaxLength(60) docRef?: string;
  @IsString() @MinLength(10) @MaxLength(300) note!: string;
}

type Item = Prisma.LostItemGetPayload<{ include: { events: true } }>;

/**
 * Phase 149: sổ đồ thất lạc có chuỗi giao nhận. Mỗi bước (ghi sổ, ảnh, chuyển chỗ, niêm phong, trả / gửi / thanh lý) là một dòng
 * chỉ thêm. Đồ giá trị cao: ảnh lúc tìm thấy, niêm phong cất két (người có HK.LOSTFOUND.SAFE), trả khách phải đối chiếu giấy tờ
 * (lưu loại + 4 ký tự cuối) và ảnh biên bản; gửi chuyển phát phải có mã vận đơn và ảnh biên nhận.
 */
@Injectable()
export class LostFoundService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly media: MediaService) {}

  private stages(it: Item) {
    return [...new Set(it.events.filter((e) => e.kind === 'PHOTO' && e.stage).map((e) => e.stage as string))];
  }

  private async view(items: Item[]) {
    const resIds = [...new Set(items.map((i) => i.reservationId).filter((x): x is string => !!x))];
    const res = resIds.length ? await this.prisma.reservation.findMany({ where: { id: { in: resIds } }, select: { id: true, code: true, checkIn: true, checkOut: true, guest: { select: { fullName: true } } } }) : [];
    const now = Date.now();
    return items.map(({ events, ...it }) => {
      const r = res.find((x) => x.id === it.reservationId);
      const photoStages = this.stages({ ...it, events });
      return {
        ...it,
        photoStages,
        photos: events.filter((e) => e.kind === 'PHOTO' && e.mediaId).map((e) => ({ id: e.mediaId as string, stage: e.stage, at: e.at, actor: e.actor })),
        events: events.map(({ mediaId: _m, sha256: _s, ...e }) => e),
        match: r ? { reservationId: r.id, code: r.code, guestName: r.guest.fullName, checkIn: r.checkIn.toISOString().slice(0, 10), checkOut: r.checkOut.toISOString().slice(0, 10), kind: it.matchKind } : null,
        sealOverdue: it.highValue && it.status === LostItemStatus.HELD && now - it.foundAt.getTime() > sealHours() * 3600_000,
      };
    });
  }

  async list(propertyId: string, status?: LostItemStatus) {
    const items = await this.prisma.lostItem.findMany({ where: { propertyId, ...(status ? { status } : {}) }, include: { events: { orderBy: { at: 'asc' } } }, orderBy: { foundAt: 'desc' }, take: 500 });
    return this.view(items);
  }

  /** Tìm đồ còn giữ ở các cơ sở người dùng xem được (khách gọi hỏi, đồ có thể nhặt ở cơ sở khác) */
  async search(q: string, u: AuthUser) {
    const term = q.trim();
    if (term.length < 2) throw new BadRequestException('Nhập ít nhất 2 ký tự');
    const props = await this.prisma.property.findMany({ select: { id: true } });
    const pids = props.map((p) => p.id).filter((pid) => can(u, LOST_ROLES, pid));
    const items = await this.prisma.lostItem.findMany({
      where: { propertyId: { in: pids }, status: { in: OPEN }, OR: [{ description: { contains: term, mode: 'insensitive' } }, { itemNo: { contains: term.toUpperCase() } }, { guestName: { contains: term, mode: 'insensitive' } }, { roomNumber: term }] },
      include: { events: { orderBy: { at: 'asc' } } },
      orderBy: { foundAt: 'desc' },
      take: 50,
    });
    return this.view(items);
  }

  private async load(id: string, u: AuthUser, tx: Tx | PrismaService = this.prisma, lock = false) {
    if (lock) await tx.$queryRaw`SELECT id FROM lost_items WHERE id = ${id}::uuid FOR UPDATE`;
    const it = await tx.lostItem.findUnique({ where: { id }, include: { events: { orderBy: { at: 'asc' } } } });
    if (!it) throw new NotFoundException('Không có đồ thất lạc này');
    if (!can(u, LOST_ROLES, it.propertyId) || !hasPerm(u, 'HK.LOSTFOUND', it.propertyId)) throw new ForbiddenException('Không có quyền với sổ đồ thất lạc của cơ sở này');
    return it;
  }
  private assertOpen(it: Item) {
    if (!OPEN.includes(it.status)) throw new ConflictException({ statusCode: 409, code: 'LOST_ITEM_CLOSED', message: 'Đồ đã trả / gửi / thanh lý' });
  }
  private assertSafe(it: Item, u: AuthUser, what: string) {
    if (!hasPerm(u, 'HK.LOSTFOUND.SAFE', it.propertyId)) throw new ForbiddenException(`${what}: cần quyền két đồ giá trị cao (HK.LOSTFOUND.SAFE)`);
  }

  async get(id: string, u: AuthUser) {
    return (await this.view([await this.load(id, u)]))[0];
  }

  /** Đặt phòng liên quan phòng nơi nhặt: khách đang ở (nếu có) hoặc đặt phòng trả phòng gần nhất trước giờ nhặt */
  private async matchReservation(tx: Tx, propertyId: string, roomNumber: string | undefined, foundAt: Date) {
    if (!roomNumber) return null;
    const room = await tx.room.findUnique({ where: { propertyId_number: { propertyId, number: roomNumber } }, select: { id: true } });
    if (!room) return null;
    const inHouse = await tx.reservation.findFirst({ where: { propertyId, status: ReservationStatus.CHECKED_IN, rooms: { some: { roomId: room.id } } }, select: { id: true } });
    if (inHouse) return { id: inHouse.id, kind: 'IN_HOUSE' };
    const last = await tx.reservation.findFirst({ where: { propertyId, status: ReservationStatus.CHECKED_OUT, checkedOutAt: { lte: foundAt }, rooms: { some: { roomId: room.id } } }, orderBy: { checkedOutAt: 'desc' }, select: { id: true } });
    return last ? { id: last.id, kind: 'LAST_CHECKOUT' } : null;
  }

  async create(dto: LostItemDto, u: AuthUser) {
    const foundAt = dto.foundAt ? new Date(dto.foundAt) : new Date();
    if (Number.isNaN(foundAt.getTime()) || foundAt.getTime() > Date.now() + 60_000) throw new BadRequestException('Giờ tìm thấy không hợp lệ');
    const category = dto.category ?? 'OTHER';
    const estimatedValue = dto.estimatedValue ? BigInt(dto.estimatedValue) : null;
    const highValue = isLostHighValue(category, estimatedValue, highValueThreshold());
    return this.prisma.$transaction(async (tx) => {
      const ym = vnDate(foundAt).slice(2, 7).replace('-', '');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'lost:' + ym}))`;
      const n = await tx.lostItem.count({ where: { itemNo: { startsWith: `LF${ym}-` } } });
      const roomNumber = dto.roomNumber?.trim() || undefined;
      const match = await this.matchReservation(tx, dto.propertyId, roomNumber, foundAt);
      const it = await tx.lostItem.create({
        data: {
          itemNo: `LF${ym}-${String(n + 1).padStart(4, '0')}`, propertyId: dto.propertyId, foundAt, location: dto.location.trim(), roomNumber: roomNumber ?? null, description: dto.description.trim(),
          storedAt: dto.storedAt?.trim() || null, guestName: dto.guestName?.trim() || null, foundBy: u.fullName || u.username, foundByUser: u.username, createdBy: u.username,
          category, estimatedValue, highValue, reservationId: match?.id ?? null, matchKind: match?.kind ?? null,
        },
      });
      await tx.lostItemEvent.create({ data: { itemId: it.id, kind: 'FOUND', location: [dto.location.trim(), roomNumber ? `phòng ${roomNumber}` : null, it.storedAt ? `cất tại ${it.storedAt}` : null].filter(Boolean).join(', '), actor: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'lost_item.create', entity: 'lost_item', entityId: it.id, after: { itemNo: it.itemNo, category, highValue, reservationId: it.reservationId, matchKind: it.matchKind } });
      return it;
    });
  }

  /** Ảnh theo bước (tìm thấy, niêm phong, biên bản trả, biên nhận chuyển phát, biên bản thanh lý): tệp niêm phong, kèm SHA-256 */
  async photo(id: string, stage: string, file: { buffer: Buffer; originalname?: string } | undefined, u: AuthUser) {
    if (!(LOST_PHOTO_STAGES as readonly string[]).includes(stage)) throw new BadRequestException('Chọn bước của ảnh');
    const it = await this.load(id, u);
    this.assertOpen(it);
    if (stage !== 'FOUND' && it.highValue) this.assertSafe(it, u, 'Ảnh niêm phong / biên bản đồ giá trị cao');
    const m = await this.media.store(it.propertyId, file, { category: 'LOST_FOUND', title: `${it.itemNo} ${stage}`, status: MediaStatus.APPROVED }, u);
    return this.prisma.$transaction(async (tx) => {
      const cur = await this.load(id, u, tx, true);
      this.assertOpen(cur);
      const e = await tx.lostItemEvent.create({ data: { itemId: id, kind: 'PHOTO', stage, mediaId: m.id, sha256: m.sha256, actor: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: it.propertyId, action: 'lost_item.photo', entity: 'lost_item', entityId: id, after: { itemNo: it.itemNo, stage, mediaId: m.id, sha256: m.sha256 } });
      return { id: e.id, mediaId: m.id, stage: stage as LostPhotoStage };
    });
  }

  async photoFile(id: string, mediaId: string, u: AuthUser) {
    const it = await this.load(id, u);
    const ev = it.events.find((e) => e.mediaId === mediaId);
    if (!ev) throw new NotFoundException('Ảnh không thuộc đồ này');
    const f = await this.media.sealedFile(it.propertyId, mediaId);
    await this.audit.log(this.prisma, { actor: u.username, propertyId: it.propertyId, action: 'lost_item.photo_view', entity: 'lost_item', entityId: id, after: { itemNo: it.itemNo, mediaId, intact: f.sha256 === ev.sha256 } });
    return f;
  }

  async move(id: string, dto: LostMoveDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const it = await this.load(id, u, tx, true);
      this.assertOpen(it);
      if (it.status === LostItemStatus.SEALED_IN_SAFE) this.assertSafe(it, u, 'Chuyển đồ đang niêm phong');
      const storedAt = dto.storedAt.trim();
      await tx.lostItem.update({ where: { id }, data: { storedAt } });
      await tx.lostItemEvent.create({ data: { itemId: id, kind: 'MOVED', location: storedAt, note: dto.note?.trim() || null, actor: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: it.propertyId, action: 'lost_item.move', entity: 'lost_item', entityId: id, before: { storedAt: it.storedAt }, after: { storedAt } });
      return { ok: true };
    });
  }

  /** Niêm phong cất két: đồ giá trị cao phải có ảnh lúc tìm thấy */
  async seal(id: string, dto: LostSealDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const it = await this.load(id, u, tx, true);
      this.assertSafe(it, u, 'Niêm phong cất két');
      if (it.status !== LostItemStatus.HELD) throw new ConflictException({ statusCode: 409, code: 'LOST_ITEM_STATE', message: it.status === LostItemStatus.SEALED_IN_SAFE ? 'Đồ đã niêm phong' : 'Đồ đã đóng' });
      if (it.highValue && !this.stages(it).includes('FOUND')) throw new ConflictException({ statusCode: 409, code: 'LOST_PHOTO_REQUIRED', message: 'Đồ giá trị cao: chụp ảnh lúc tìm thấy trước khi niêm phong' });
      const sealNo = dto.sealNo.trim().toUpperCase();
      const storedAt = dto.storedAt.trim();
      await tx.lostItem.update({ where: { id }, data: { status: LostItemStatus.SEALED_IN_SAFE, sealNo, sealedAt: new Date(), sealedBy: u.username, storedAt } });
      await tx.lostItemEvent.create({ data: { itemId: id, kind: 'SEALED', location: storedAt, note: `Túi niêm phong số ${sealNo}`, actor: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: it.propertyId, action: 'lost_item.seal', entity: 'lost_item', entityId: id, after: { itemNo: it.itemNo, sealNo, storedAt }, sensitive: true });
      return { ok: true };
    });
  }

  /** Mở niêm phong (kiểm tra, khách đến nhận, chuyển két): có lý do, nhật ký nhạy cảm */
  async unseal(id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const it = await this.load(id, u, tx, true);
      this.assertSafe(it, u, 'Mở niêm phong');
      if (it.status !== LostItemStatus.SEALED_IN_SAFE) throw new ConflictException({ statusCode: 409, code: 'LOST_ITEM_STATE', message: 'Đồ chưa niêm phong' });
      await tx.lostItem.update({ where: { id }, data: { status: LostItemStatus.HELD } });
      await tx.lostItemEvent.create({ data: { itemId: id, kind: 'UNSEALED', note: `Mở túi ${it.sealNo ?? ''}: ${reason.trim()}`, actor: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: it.propertyId, action: 'lost_item.unseal', entity: 'lost_item', entityId: id, after: { itemNo: it.itemNo, sealNo: it.sealNo, reason: reason.trim() }, sensitive: true });
      return { ok: true };
    });
  }

  /** Khách gọi hỏi / nhận là đồ của mình: ghi lại trên chuỗi giao nhận */
  async note(id: string, kind: 'CLAIM' | 'NOTE', note: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const it = await this.load(id, u, tx, true);
      this.assertOpen(it);
      await tx.lostItemEvent.create({ data: { itemId: id, kind, note: note.trim(), actor: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: it.propertyId, action: kind === 'CLAIM' ? 'lost_item.claim' : 'lost_item.note', entity: 'lost_item', entityId: id, after: { itemNo: it.itemNo } });
      return { ok: true };
    });
  }

  /** Trả khách hoặc gửi chuyển phát. Đồ giá trị cao: người có quyền két, đã mở niêm phong hoặc chưa niêm phong, đủ ảnh và đối chiếu. */
  async release(id: string, dto: LostReleaseDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const it = await this.load(id, u, tx, true);
      this.assertOpen(it);
      if (it.highValue) this.assertSafe(it, u, 'Trả / gửi đồ giá trị cao');
      const idLast4 = dto.idLast4?.trim().toUpperCase() || null;
      const err = lostReleaseError({ highValue: it.highValue, photoStages: this.stages(it) }, { ...dto, idLast4 });
      if (err) throw new BadRequestException({ statusCode: 400, code: 'LOST_RELEASE_INCOMPLETE', message: err });
      const shipped = dto.outcome === 'SHIPPED';
      await tx.lostItem.update({
        where: { id },
        data: {
          status: shipped ? LostItemStatus.SHIPPED : LostItemStatus.RETURNED, returnedTo: dto.recipientName.trim(), closeNote: dto.note.trim(), closedAt: new Date(), releasedBy: u.username,
          recipientIdType: shipped ? null : dto.idType ?? null, recipientIdLast4: shipped ? null : idLast4,
          carrier: shipped ? dto.carrier!.trim() : null, trackingNo: shipped ? dto.trackingNo!.trim().toUpperCase() : null,
        },
      });
      await tx.lostItemEvent.create({ data: { itemId: id, kind: shipped ? 'SHIPPED' : 'RELEASED', note: shipped ? `Gửi ${dto.recipientName.trim()} qua ${dto.carrier!.trim()}, vận đơn ${dto.trackingNo!.trim().toUpperCase()}. ${dto.note.trim()}` : `Trả ${dto.recipientName.trim()}${dto.idType ? `, đối chiếu ${dto.idType} …${idLast4}` : ''}. ${dto.note.trim()}`, actor: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: it.propertyId, action: shipped ? 'lost_item.shipped' : 'lost_item.returned', entity: 'lost_item', entityId: id, before: { status: it.status }, after: { itemNo: it.itemNo, recipient: dto.recipientName.trim(), idType: dto.idType ?? null, carrier: dto.carrier ?? null, trackingNo: dto.trackingNo ?? null }, sensitive: it.highValue });
      return tx.lostItem.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Thanh lý: quản lý; đồ thường giữ đủ LOST_HOLD_DAYS; đồ giá trị cao chỉ giao nộp công an / UBND cấp xã kèm biên bản */
  async dispose(id: string, dto: LostDisposeDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const it = await this.load(id, u, tx, true);
      this.assertOpen(it);
      if (!can(u, [Role.MANAGER], it.propertyId)) throw new ForbiddenException('Thanh lý đồ thất lạc do quản lý thực hiện');
      const err = lostDisposalError({ highValue: it.highValue, foundOn: vnDate(it.foundAt) }, dto.method, todayVN(), holdDays(), dto.docRef);
      if (err) throw new BadRequestException({ statusCode: 400, code: 'LOST_DISPOSAL_INVALID', message: err });
      if (it.highValue && !this.stages(it).includes('DISPOSAL')) throw new ConflictException({ statusCode: 409, code: 'LOST_PHOTO_REQUIRED', message: 'Đồ giá trị cao: chụp biên bản giao nộp trước khi đóng' });
      await tx.lostItem.update({ where: { id }, data: { status: LostItemStatus.DISPOSED, disposalMethod: dto.method, disposalRef: dto.docRef?.trim() || null, closeNote: dto.note.trim(), closedAt: new Date(), releasedBy: u.username } });
      await tx.lostItemEvent.create({ data: { itemId: id, kind: 'DISPOSED', note: `${dto.method}${dto.docRef ? ` (${dto.docRef.trim()})` : ''}: ${dto.note.trim()}`, actor: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: it.propertyId, action: 'lost_item.disposed', entity: 'lost_item', entityId: id, before: { status: it.status }, after: { itemNo: it.itemNo, method: dto.method, docRef: dto.docRef ?? null }, sensitive: true });
      return tx.lostItem.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Cách đóng cũ: trả khách (đồ thường) hoặc thanh lý cho từ thiện */
  async closeLegacy(id: string, dto: CloseLostItemDto, u: AuthUser) {
    if (dto.status === 'RETURNED') {
      if (!dto.returnedTo?.trim()) throw new BadRequestException('Ghi người nhận');
      return this.release(id, { outcome: 'RETURNED', recipientName: dto.returnedTo, note: dto.note }, u);
    }
    return this.dispose(id, { method: 'DONATED', note: `Thanh lý: ${dto.note.trim()}` }, u);
  }
}

@Controller()
export class LostFoundController {
  constructor(private readonly svc: LostFoundService) {}

  @Get('properties/:propertyId/lost-items')
  @Allow(LOST_ROLES, 'param:propertyId')
  list(@Param('propertyId') pid: string, @Query('status') status?: string) {
    return this.svc.list(pid, Object.values(LostItemStatus).includes(status as LostItemStatus) ? (status as LostItemStatus) : undefined);
  }
  @Get('lost-items/search')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  search(@Query('q') q: string | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.search(q ?? '', u);
  }
  @Get('lost-items/:id')
  @Allow(LOST_ROLES, 'any')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.get(id, u);
  }
  @Post('lost-items')
  @Allow(LOST_ROLES, 'body:propertyId')
  @Perm('HK.LOSTFOUND')
  create(@Body() dto: LostItemDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }
  @Post('lost-items/:id/photos')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: mediaMaxBytes() } }))
  photo(@Param('id', ParseUUIDPipe) id: string, @Query('stage') stage: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.photo(id, stage ?? 'FOUND', file, u);
  }
  @Get('lost-items/:id/photos/:mediaId')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  @Sensitive()
  async photoFile(@Param('id', ParseUUIDPipe) id: string, @Param('mediaId', ParseUUIDPipe) mediaId: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.photoFile(id, mediaId, u);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'");
    res.end(f.data);
  }
  @Post('lost-items/:id/move')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LostMoveDto, @CurrentUser() u: AuthUser) {
    return this.svc.move(id, dto, u);
  }
  @Post('lost-items/:id/seal')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  seal(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LostSealDto, @CurrentUser() u: AuthUser) {
    return this.svc.seal(id, dto, u);
  }
  @Post('lost-items/:id/unseal')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  unseal(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LostReasonDto, @CurrentUser() u: AuthUser) {
    return this.svc.unseal(id, dto.reason, u);
  }
  @Post('lost-items/:id/claim')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  claim(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LostNoteDto, @CurrentUser() u: AuthUser) {
    return this.svc.note(id, 'CLAIM', dto.note, u);
  }
  @Post('lost-items/:id/note')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  addNote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LostNoteDto, @CurrentUser() u: AuthUser) {
    return this.svc.note(id, 'NOTE', dto.note, u);
  }
  @Post('lost-items/:id/release')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  release(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LostReleaseDto, @CurrentUser() u: AuthUser) {
    return this.svc.release(id, dto, u);
  }
  @Post('lost-items/:id/dispose')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  dispose(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LostDisposeDto, @CurrentUser() u: AuthUser) {
    return this.svc.dispose(id, dto, u);
  }
  @Post('lost-items/:id/close')
  @Allow(LOST_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  close(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseLostItemDto, @CurrentUser() u: AuthUser) {
    return this.svc.closeLegacy(id, dto, u);
  }
}
