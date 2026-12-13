import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { FolioStatus, MediaStatus, ReservationStatus, Role } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { createHash } from 'crypto';
import type { Response } from 'express';
import {
  b2bLineCheck, LAUNDRY_STREAM_LABEL, LAUNDRY_STREAMS, parseHhmm, slaMinutesLeft, VALET_CONDITIONS, VALET_SERVICES, VALET_SLA_DEFAULT, valetDueAt, valetNeedsPhoto, valetTag, type LaundryStream,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { runsBackground } from '../common/runtime-role';
import { FolioService } from '../folio/folio.service';
import { routeFolioTx } from '../folio/routing';
import { mediaMaxBytes } from '../media/media-storage';
import { MediaService } from '../media/media.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';

const PLANT = [Role.HOUSEKEEPING, Role.STOREKEEPER, Role.MANAGER];
const VALET = [Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.MANAGER];
const VIEW = [Role.HOUSEKEEPING, Role.STOREKEEPER, Role.MANAGER, Role.FRONT_OFFICE, Role.ACCOUNTANT];
const OPEN_STATUSES = ['RECEIVED', 'PROCESSING', 'READY'];
const PREFIX: Record<LaundryStream, string> = { CHAIN_INTERNAL_LINEN: 'LN', GUEST_VALET_ITEMIZED: 'VL', EXTERNAL_B2B_CLIENT: 'BB' };
const vnd = (n: bigint) => n.toLocaleString('vi-VN');
const ymVN = (d = new Date()) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(2, 7).replace('-', '');
export const valetSla = () => ({
  cutoff: parseHhmm(process.env.LAUNDRY_VALET_CUTOFF, VALET_SLA_DEFAULT.cutoff),
  dueTime: parseHhmm(process.env.LAUNDRY_VALET_DUE_TIME, VALET_SLA_DEFAULT.dueTime),
  expressHours: (() => { const n = Number(process.env.LAUNDRY_VALET_EXPRESS_HOURS ?? VALET_SLA_DEFAULT.expressHours); return Number.isInteger(n) && n >= 1 && n <= 24 ? n : VALET_SLA_DEFAULT.expressHours; })(),
});
const expressSurchargeBp = () => { const n = Number(process.env.LAUNDRY_EXPRESS_SURCHARGE_BP ?? 5000); return Number.isInteger(n) && n >= 0 && n <= 20000 ? n : 5000; };
const claimDaysDefault = () => { const n = Number(process.env.LAUNDRY_CLAIM_DAYS ?? 7); return Number.isInteger(n) && n >= 1 && n <= 90 ? n : 7; };

class ValetItemDto {
  @IsString() @MinLength(2) @MaxLength(120) description!: string;
  @IsIn(VALET_SERVICES) service!: (typeof VALET_SERVICES)[number];
  @Matches(/^\d{1,9}$/) unitPrice!: string;
  @IsIn(VALET_CONDITIONS) conditionCode!: (typeof VALET_CONDITIONS)[number];
  @IsOptional() @IsString() @MaxLength(300) conditionNote?: string;
}
export class ValetOrderDto {
  @IsString() reservationId!: string;
  /** xưởng giặt (cơ sở có xưởng); bỏ trống = giặt tại cơ sở của khách */
  @IsOptional() @IsString() plantPropertyId?: string;
  @IsOptional() @IsBoolean() express?: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => ValetItemDto) items!: ValetItemDto[];
}
export class LaundryClientDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/) code!: string;
  @IsString() @MinLength(2) @MaxLength(150) name!: string;
  @IsOptional() @IsString() @MaxLength(20) taxCode?: string;
  @IsOptional() @IsString() @MaxLength(100) contactName?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) email?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) claimDays?: number;
}
export class LaundryClientPatchDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(100) contactName?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) email?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) claimDays?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class B2bLineDto {
  @IsString() @MinLength(2) @MaxLength(120) description!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) quantity!: number;
  @IsOptional() @Matches(/^\d{1,9}$/) unitPrice?: string;
}
export class B2bOrderDto {
  @IsString() clientId!: string;
  @IsOptional() @IsString() promisedAt?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => B2bLineDto) items!: B2bLineDto[];
}
export class ProcessDto {
  @IsOptional() @IsString() batchId?: string;
}
class DeliverLineDto {
  @IsString() itemId!: string;
  @Type(() => Number) @IsInt() @Min(0) deliveredQty!: number;
  @Type(() => Number) @IsInt() @Min(0) damagedQty!: number;
}
export class DeliverDto {
  @IsOptional() @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => DeliverLineDto) lines?: DeliverLineDto[];
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) signoffName?: string;
  /** chữ ký vẽ trên màn hình: data:image/png;base64,... */
  @IsOptional() @IsString() @MaxLength(400_000) signaturePng?: string;
}
export class CancelDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}
export class ClaimDto {
  @IsOptional() @IsString() itemId?: string;
  @IsIn(['DAMAGE', 'LOSS', 'STAIN', 'OTHER']) kind!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) quantity!: number;
  @IsString() @MinLength(5) @MaxLength(500) description!: string;
  @IsOptional() @Matches(/^\d{1,12}$/) amountClaimed?: string;
}
export class ClaimDecideDto {
  @IsIn(['ACCEPTED', 'REJECTED']) decision!: 'ACCEPTED' | 'REJECTED';
  @IsOptional() @Matches(/^\d{1,12}$/) amountAccepted?: string;
  @IsString() @MinLength(5) @MaxLength(500) note!: string;
}
export class ClaimSettleDto {
  @IsString() @MinLength(3) @MaxLength(120) settlementRef!: string;
}

/** Số phiếu theo xưởng, luồng và tháng: VL2612-0001 (khoá theo khoá tư vấn để không trùng) */
async function nextOrderNo(tx: Tx, plant: string, stream: LaundryStream) {
  const prefix = `${PREFIX[stream]}${ymVN()}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'laundry:' + prefix}))`;
  const n = await tx.laundryOrder.count({ where: { orderNo: { startsWith: prefix } } });
  return `${prefix}${String(n + 1).padStart(4, '0')}`;
}

/**
 * Phase 154: đồ vải nội bộ vào xưởng của cơ sở chị em thành phiếu luồng CHAIN_INTERNAL_LINEN (gọi khi xưởng xác nhận nhận chuyến
 * hoặc khi cơ sở nhận về mà xưởng chưa xác nhận). deliver = cơ sở đã nhận về: phiếu giao xong, số sạch / hỏng theo từng loại.
 */
export async function chainLinenOrderTx(tx: Tx, m: { id: string; manifestNo: string; propertyId: string; counterpartPropertyId: string | null; lines: { itemId: string; sentQty: number; receivedCleanQty?: number | null; damagedQty?: number | null }[] }, actor: string, deliver: boolean) {
  if (!m.counterpartPropertyId) return null;
  // thứ tự dòng cố định theo loại đồ vải để khớp số thứ tự món giữa lúc tạo và lúc giao
  const lines = [...m.lines].sort((a, b) => a.itemId.localeCompare(b.itemId));
  let o = await tx.laundryOrder.findUnique({ where: { linenManifestId: m.id }, include: { items: true } });
  if (!o) {
    const names = new Map((await tx.linenItem.findMany({ where: { id: { in: m.lines.map((l) => l.itemId) } }, select: { id: true, name: true } })).map((i) => [i.id, i.name]));
    const orderNo = await nextOrderNo(tx, m.counterpartPropertyId, 'CHAIN_INTERNAL_LINEN');
    o = await tx.laundryOrder.create({
      data: {
        orderNo, plantPropertyId: m.counterpartPropertyId, stream: 'CHAIN_INTERNAL_LINEN', receivedBy: actor, sourcePropertyId: m.propertyId, linenManifestId: m.id, note: `Phiếu giao nhận đồ vải ${m.manifestNo}`,
        items: { create: lines.map((l, i) => ({ seq: i + 1, tag: valetTag(orderNo, i + 1), description: names.get(l.itemId) ?? 'Đồ vải', quantity: l.sentQty })) },
      },
      include: { items: true },
    });
  }
  if (deliver && o.status !== 'DELIVERED' && o.status !== 'CANCELLED') {
    for (const [i, l] of lines.entries()) {
      const it = o.items.find((x) => x.seq === i + 1);
      if (it) await tx.laundryOrderItem.update({ where: { id: it.id }, data: { deliveredQty: l.receivedCleanQty ?? 0, damagedQty: l.damagedQty ?? 0 } });
    }
    await tx.laundryOrder.update({ where: { id: o.id }, data: { status: 'DELIVERED', deliveredAt: new Date(), deliveredBy: actor, readyAt: o.readyAt ?? new Date() } });
  }
  return o.id;
}

@Injectable()
export class LaundryOrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('LaundryOrders');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly folio: FolioService,
    private readonly media: MediaService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.LAUNDRY_SLA_SCAN_MS ?? 5 * 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scanSla().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private canPlant(u: AuthUser, plant: string) {
    return can(u, PLANT, plant) && hasPerm(u, 'IV.LAUNDRY', plant);
  }
  private canValet(u: AuthUser, pid: string | null) {
    return !!pid && can(u, VALET, pid) && hasPerm(u, 'HK.VALET', pid);
  }
  private canSee(u: AuthUser, o: { plantPropertyId: string; sourcePropertyId: string | null }) {
    return can(u, VIEW, o.plantPropertyId) || (!!o.sourcePropertyId && can(u, VIEW, o.sourcePropertyId));
  }

  private async load(id: string, tx: Tx | PrismaService = this.prisma, lock = false) {
    if (lock) await (tx as Tx).$queryRaw`SELECT id FROM laundry_orders WHERE id = ${id}::uuid FOR UPDATE`;
    const o = await tx.laundryOrder.findUnique({ where: { id }, include: { items: { orderBy: { seq: 'asc' } }, client: true, claims: { orderBy: { openedAt: 'asc' } }, batch: { select: { id: true, batchNo: true, laundryStream: true } } } });
    if (!o) throw new NotFoundException('Không có phiếu giặt');
    return o;
  }
  private view(o: Awaited<ReturnType<LaundryOrdersService['load']>>, now = new Date()) {
    return {
      ...o,
      streamLabel: LAUNDRY_STREAM_LABEL[o.stream as LaundryStream],
      minutesLeft: o.dueAt && OPEN_STATUSES.includes(o.status) ? slaMinutesLeft(o.dueAt, now) : null,
      total: o.items.reduce((a, i) => a + i.unitPrice * BigInt(i.quantity), 0n),
    };
  }

  async list(plant: string, q: { stream?: string; status?: string; q?: string }, u: AuthUser) {
    const stream = (LAUNDRY_STREAMS as readonly string[]).includes(q.stream ?? '') ? q.stream : undefined;
    const status = q.status === 'OPEN' ? { in: OPEN_STATUSES } : q.status && ['RECEIVED', 'PROCESSING', 'READY', 'DELIVERED', 'CANCELLED'].includes(q.status) ? q.status : undefined;
    const term = q.q?.trim();
    const rows = await this.prisma.laundryOrder.findMany({
      where: {
        OR: [{ plantPropertyId: plant }, { sourcePropertyId: plant }], stream, status,
        ...(term ? { AND: [{ OR: [{ orderNo: { contains: term.toUpperCase() } }, { roomNumber: term }, { guestName: { contains: term, mode: 'insensitive' } }, { items: { some: { tag: { contains: term.toUpperCase() } } } }] }] } : {}),
      },
      include: { items: { orderBy: { seq: 'asc' } }, client: true, claims: true, batch: { select: { id: true, batchNo: true, laundryStream: true } } },
      orderBy: [{ receivedAt: 'desc' }], take: 300,
    });
    const now = new Date();
    const visible = rows.filter((o) => this.canSee(u, o));
    const valetOpen = visible.filter((o) => o.stream === 'GUEST_VALET_ITEMIZED' && OPEN_STATUSES.includes(o.status));
    return {
      orders: visible.map((o) => this.view(o, now)),
      summary: {
        open: visible.filter((o) => OPEN_STATUSES.includes(o.status)).length,
        valetOpen: valetOpen.length,
        valetLate: valetOpen.filter((o) => o.dueAt && o.dueAt < now).length,
        valetDueSoon: valetOpen.filter((o) => o.dueAt && o.dueAt >= now && slaMinutesLeft(o.dueAt, now) <= 60).length,
        openClaims: visible.reduce((a, o) => a + o.claims.filter((c) => c.status === 'OPEN' || c.status === 'ACCEPTED').length, 0),
      },
      sla: valetSla(),
    };
  }

  /** Khách đang ở của cơ sở để nhận đồ giặt (phòng, mã đặt phòng, tên khách) */
  async inHouse(propertyId: string, u: AuthUser) {
    if (!this.canValet(u, propertyId)) throw new ForbiddenException('Cần quyền nhận đồ giặt của khách (HK.VALET) tại cơ sở này');
    const rs = await this.prisma.reservation.findMany({
      where: { propertyId, status: ReservationStatus.CHECKED_IN },
      select: { id: true, code: true, guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } } },
      orderBy: { code: 'asc' }, take: 300,
    });
    return rs.map((r) => ({ id: r.id, code: r.code, guestName: r.guest?.fullName ?? '', rooms: r.rooms.map((x) => x.room?.number).filter(Boolean) }));
  }

  async get(id: string, u: AuthUser) {
    const o = await this.load(id);
    if (!this.canSee(u, o)) throw new ForbiddenException('Không có quyền xem phiếu giặt này');
    return this.view(o);
  }

  async createValet(propertyId: string, dto: ValetOrderDto, u: AuthUser) {
    if (!this.canValet(u, propertyId)) throw new ForbiddenException('Cần quyền nhận đồ giặt của khách (HK.VALET) tại cơ sở này');
    for (const [i, it] of dto.items.entries()) {
      if (valetNeedsPhoto(it.conditionCode) && (it.conditionNote ?? '').trim().length < 3) throw new BadRequestException(`Món ${i + 1}: ghi rõ tình trạng trước giặt (vết bẩn, rách…)`);
    }
    const plant = dto.plantPropertyId || propertyId;
    if (!(await this.prisma.property.findUnique({ where: { id: plant }, select: { id: true } }))) throw new BadRequestException('Không có xưởng giặt này');
    const r = await this.prisma.reservation.findUnique({ where: { id: dto.reservationId }, include: { guest: { select: { fullName: true } }, rooms: { include: { room: { select: { number: true } } } } } });
    if (!r || r.propertyId !== propertyId) throw new NotFoundException('Không có đặt phòng ở cơ sở này');
    if (r.status !== ReservationStatus.CHECKED_IN) throw new ConflictException({ statusCode: 409, code: 'VALET_NOT_IN_HOUSE', message: 'Chỉ nhận đồ giặt của khách đang ở' });
    const receivedAt = new Date();
    const dueAt = valetDueAt(receivedAt, !!dto.express, valetSla());
    return this.prisma.$transaction(async (tx) => {
      const orderNo = await nextOrderNo(tx, plant, 'GUEST_VALET_ITEMIZED');
      const o = await tx.laundryOrder.create({
        data: {
          orderNo, plantPropertyId: plant, stream: 'GUEST_VALET_ITEMIZED', receivedAt, receivedBy: u.username, express: !!dto.express, dueAt, note: dto.note?.trim() || null,
          sourcePropertyId: propertyId, reservationId: r.id, roomNumber: r.rooms[0]?.room.number ?? null, guestName: r.guest.fullName,
          items: { create: dto.items.map((it, i) => ({ seq: i + 1, tag: valetTag(orderNo, i + 1), description: it.description.trim(), service: it.service, unitPrice: BigInt(it.unitPrice), conditionCode: it.conditionCode, conditionNote: it.conditionNote?.trim() || null })) },
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'laundry.valet_create', entity: 'laundry_order', entityId: o.id, after: { orderNo, reservation: r.code, items: dto.items.length, express: !!dto.express, dueAt, plant } });
      return this.view(await this.load(o.id, tx));
    });
  }

  async createB2b(plant: string, dto: B2bOrderDto, u: AuthUser) {
    if (!this.canPlant(u, plant)) throw new ForbiddenException('Cần quyền xưởng giặt (IV.LAUNDRY) tại cơ sở này');
    const c = await this.prisma.laundryClient.findUnique({ where: { id: dto.clientId } });
    if (!c || c.plantPropertyId !== plant || !c.isActive) throw new BadRequestException('Khách sỉ không thuộc xưởng này hoặc đã ngừng');
    const promised = dto.promisedAt ? new Date(dto.promisedAt) : null;
    if (promised && (Number.isNaN(promised.getTime()) || promised.getTime() < Date.now())) throw new BadRequestException('Hẹn giao phải sau hiện tại');
    return this.prisma.$transaction(async (tx) => {
      const orderNo = await nextOrderNo(tx, plant, 'EXTERNAL_B2B_CLIENT');
      const o = await tx.laundryOrder.create({
        data: {
          orderNo, plantPropertyId: plant, stream: 'EXTERNAL_B2B_CLIENT', receivedBy: u.username, dueAt: promised, clientId: c.id, note: dto.note?.trim() || null,
          items: { create: dto.items.map((it, i) => ({ seq: i + 1, tag: valetTag(orderNo, i + 1), description: it.description.trim(), quantity: it.quantity, unitPrice: it.unitPrice ? BigInt(it.unitPrice) : 0n })) },
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: plant, action: 'laundry.b2b_create', entity: 'laundry_order', entityId: o.id, after: { orderNo, client: c.code, lines: dto.items.map((i) => ({ d: i.description, q: i.quantity })) } });
      return this.view(await this.load(o.id, tx));
    });
  }

  async photo(id: string, itemId: string, file: { buffer: Buffer; originalname?: string } | undefined, u: AuthUser) {
    const o = await this.load(id);
    if (o.stream !== 'GUEST_VALET_ITEMIZED') throw new BadRequestException('Chỉ đồ giặt của khách chụp ảnh từng món');
    if (!this.canValet(u, o.sourcePropertyId) && !this.canPlant(u, o.plantPropertyId)) throw new ForbiddenException('Không có quyền với phiếu giặt này');
    if (!OPEN_STATUSES.includes(o.status)) throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_ORDER_CLOSED', message: 'Phiếu đã giao / huỷ' });
    const it = o.items.find((x) => x.id === itemId);
    if (!it) throw new NotFoundException('Món không thuộc phiếu');
    if (it.photoSha256 && o.status !== 'RECEIVED') throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_LOCKED', message: 'Đồ đã vào giặt, không thay ảnh trước giặt được' });
    const m = await this.media.store(o.sourcePropertyId ?? o.plantPropertyId, file, { category: 'LAUNDRY', title: `${it.tag} trước giặt`, status: MediaStatus.APPROVED }, u);
    await this.prisma.$transaction(async (tx) => {
      await tx.laundryOrderItem.update({ where: { id: itemId }, data: { photoMediaId: m.id, photoSha256: m.sha256 } });
      await this.audit.log(tx, { actor: u.username, propertyId: o.plantPropertyId, action: 'laundry.photo', entity: 'laundry_order', entityId: id, after: { tag: it.tag, mediaId: m.id, sha256: m.sha256 } });
    });
    return { ok: true, mediaId: m.id };
  }

  async photoFile(id: string, mediaId: string, u: AuthUser) {
    const o = await this.load(id);
    if (!this.canSee(u, o)) throw new ForbiddenException('Không có quyền xem phiếu giặt này');
    const it = o.items.find((x) => x.photoMediaId === mediaId);
    const isSign = o.signoffMediaId === mediaId;
    if (!it && !isSign) throw new NotFoundException('Ảnh không thuộc phiếu này');
    const f = await this.media.sealedFile(isSign ? o.plantPropertyId : (o.sourcePropertyId ?? o.plantPropertyId), mediaId);
    return f;
  }

  async process(id: string, dto: ProcessDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const o = await this.load(id, tx, true);
      if (!this.canPlant(u, o.plantPropertyId)) throw new ForbiddenException('Cần quyền xưởng giặt (IV.LAUNDRY)');
      if (o.status !== 'RECEIVED' && !(o.status === 'PROCESSING' && dto.batchId && !o.batchId)) throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_ORDER_STATE', message: 'Phiếu không ở trạng thái chờ giặt' });
      if (o.stream === 'GUEST_VALET_ITEMIZED') {
        const miss = o.items.filter((i) => valetNeedsPhoto(i.conditionCode ?? 'GOOD') && !i.photoMediaId);
        if (miss.length) throw new ConflictException({ statusCode: 409, code: 'VALET_PHOTO_REQUIRED', message: `Chụp ảnh tình trạng trước giặt cho: ${miss.map((i) => i.tag).join(', ')}` });
      }
      let batchId: string | null = o.batchId;
      if (dto.batchId) {
        const b = await tx.productionBatch.findUnique({ where: { id: dto.batchId } });
        if (!b || b.plant !== 'LAUNDRY' || b.propertyId !== o.plantPropertyId) throw new BadRequestException('Mẻ giặt không thuộc xưởng giặt này');
        if (b.laundryStream && b.laundryStream !== o.stream) {
          throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_STREAM_MIXED', message: `Mẻ ${b.batchNo} đang giặt ${LAUNDRY_STREAM_LABEL[b.laundryStream as LaundryStream].toLowerCase()}: không trộn với ${LAUNDRY_STREAM_LABEL[o.stream as LaundryStream].toLowerCase()}` });
        }
        if (!b.laundryStream) await tx.productionBatch.update({ where: { id: b.id }, data: { laundryStream: o.stream } });
        batchId = b.id;
      }
      await tx.laundryOrder.update({ where: { id }, data: { status: 'PROCESSING', batchId } });
      await this.audit.log(tx, { actor: u.username, propertyId: o.plantPropertyId, action: 'laundry.process', entity: 'laundry_order', entityId: id, after: { orderNo: o.orderNo, batchId } });
      return this.view(await this.load(id, tx));
    });
  }

  async ready(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const o = await this.load(id, tx, true);
      if (!this.canPlant(u, o.plantPropertyId)) throw new ForbiddenException('Cần quyền xưởng giặt (IV.LAUNDRY)');
      if (o.status !== 'PROCESSING') throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_ORDER_STATE', message: 'Phiếu chưa giặt' });
      await tx.laundryOrder.update({ where: { id }, data: { status: 'READY', readyAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: o.plantPropertyId, action: 'laundry.ready', entity: 'laundry_order', entityId: id, after: { orderNo: o.orderNo } });
      return this.view(await this.load(id, tx));
    });
  }

  async deliver(id: string, dto: DeliverDto, u: AuthUser) {
    const o0 = await this.load(id);
    if (o0.stream === 'CHAIN_INTERNAL_LINEN') throw new BadRequestException('Đồ vải nội bộ giao xong khi cơ sở nhận về trên phiếu giao nhận đồ vải');
    if (o0.stream === 'GUEST_VALET_ITEMIZED') return this.deliverValet(id, u);
    // Khách sỉ: chữ ký trên màn hình lưu vào kho tệp trước, rồi chốt phiếu trong một giao dịch
    if (!this.canPlant(u, o0.plantPropertyId)) throw new ForbiddenException('Cần quyền xưởng giặt (IV.LAUNDRY)');
    if (o0.status !== 'READY') throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_ORDER_STATE', message: 'Phiếu chưa xong, chưa giao được' });
    if (!dto.signoffName?.trim()) throw new BadRequestException('Ghi tên người nhận hàng');
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dto.signaturePng ?? '');
    if (!m) throw new BadRequestException({ statusCode: 400, code: 'B2B_SIGNOFF_REQUIRED', message: 'Người nhận ký trên màn hình trước khi giao' });
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length < 200) throw new BadRequestException({ statusCode: 400, code: 'B2B_SIGNOFF_REQUIRED', message: 'Chữ ký trống' });
    const lines = dto.lines ?? [];
    if (lines.length !== o0.items.length || o0.items.some((i) => !lines.find((l) => l.itemId === i.id))) throw new BadRequestException('Ghi số giao và số hỏng cho mọi dòng');
    const checks = o0.items.map((i) => {
      const l = lines.find((x) => x.itemId === i.id)!;
      const c = b2bLineCheck({ receivedQty: i.quantity, deliveredQty: l.deliveredQty, damagedQty: l.damagedQty });
      if (c.error) throw new BadRequestException(`${i.description}: ${c.error}`);
      return { item: i, delivered: l.deliveredQty, damaged: l.damagedQty, short: c.shortQty };
    });
    const sig = await this.media.store(o0.plantPropertyId, { buffer: buf, originalname: 'signature.png' }, { category: 'LAUNDRY', title: `${o0.orderNo} chữ ký nhận`, status: MediaStatus.APPROVED }, u);
    const signoffAt = new Date();
    const manifest = { orderNo: o0.orderNo, client: o0.client?.code, signoffName: dto.signoffName.trim(), signoffAt: signoffAt.toISOString(), signatureSha256: sig.sha256, lines: checks.map((c) => ({ tag: c.item.tag, description: c.item.description, received: c.item.quantity, delivered: c.delivered, damaged: c.damaged, short: c.short })) };
    const manifestSha256 = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
    return this.prisma.$transaction(async (tx) => {
      const o = await this.load(id, tx, true);
      if (o.status !== 'READY') throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_ORDER_STATE', message: 'Phiếu vừa được giao / huỷ' });
      for (const c of checks) await tx.laundryOrderItem.update({ where: { id: c.item.id }, data: { deliveredQty: c.delivered, damagedQty: c.damaged } });
      await tx.laundryOrder.update({ where: { id }, data: { status: 'DELIVERED', deliveredAt: signoffAt, deliveredBy: u.username, signoffName: manifest.signoffName, signoffAt, signoffMediaId: sig.id, signoffSha256: sig.sha256, manifestSha256 } });
      let claims = 0;
      for (const c of checks.filter((x) => x.damaged > 0 || x.short > 0)) {
        const claimNo = await this.nextClaimNo(tx);
        await tx.laundryClaim.create({ data: { claimNo, orderId: id, itemId: c.item.id, kind: c.damaged > 0 ? 'DAMAGE' : 'LOSS', quantity: c.damaged + c.short, description: `Tự mở khi giao: ${c.item.description} hỏng ${c.damaged}, thiếu ${c.short}`, source: 'AUTO', openedBy: u.username } });
        claims++;
      }
      await this.audit.log(tx, { actor: u.username, propertyId: o.plantPropertyId, action: 'laundry.b2b_deliver', entity: 'laundry_order', entityId: id, after: { orderNo: o.orderNo, signoffName: manifest.signoffName, manifestSha256, signatureSha256: sig.sha256, claims } });
      return { ...this.view(await this.load(id, tx)), claimsOpened: claims };
    });
  }

  private async deliverValet(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const o = await this.load(id, tx, true);
      if (!this.canValet(u, o.sourcePropertyId) && !this.canPlant(u, o.plantPropertyId)) throw new ForbiddenException('Không có quyền giao phiếu giặt này');
      if (o.status !== 'READY') throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_ORDER_STATE', message: 'Phiếu chưa xong, chưa giao được' });
      const r = await tx.reservation.findUniqueOrThrow({ where: { id: o.reservationId! }, include: { folios: { where: { status: FolioStatus.OPEN }, orderBy: { createdAt: 'asc' } } } });
      let posted = 0n;
      const surcharge = o.express ? expressSurchargeBp() : 0;
      const priced = o.items.filter((i) => i.unitPrice > 0n && !i.folioLineId);
      if (priced.length) {
        if (!r.folios.length) throw new ConflictException({ statusCode: 409, code: 'VALET_NO_FOLIO', message: 'Khách không còn folio mở: lễ tân mở folio hoặc thu tiền trực tiếp trước khi giao' });
        const property = await lockPropertyShared(tx, r.propertyId);
        for (const it of priced) {
          const gross = it.unitPrice * BigInt(it.quantity) + (it.unitPrice * BigInt(it.quantity) * BigInt(surcharge)) / 10000n;
          const to = await routeFolioTx(tx, r.id, 'LAUNDRY', r.folios[0].id);
          const line = await this.folio.chargeTx(tx, { folioId: to.folioId, property, department: 'LAUNDRY', gross, quantity: it.quantity, description: `${to.prefix}Giặt là ${it.tag}: ${it.description}${o.express ? ' (nhanh)' : ''}`.slice(0, 300), sourceKey: `LDRY:${it.id}`, actor: u.username });
          await tx.laundryOrderItem.update({ where: { id: it.id }, data: { folioLineId: line.id, deliveredQty: it.quantity, damagedQty: 0 } });
          posted += gross;
        }
      }
      const now = new Date();
      const late = !!o.dueAt && o.dueAt < now;
      await tx.laundryOrder.update({ where: { id }, data: { status: 'DELIVERED', deliveredAt: now, deliveredBy: u.username, slaBreachedAt: late ? (o.slaBreachedAt ?? now) : o.slaBreachedAt } });
      await this.audit.log(tx, { actor: u.username, propertyId: o.sourcePropertyId ?? o.plantPropertyId, action: 'laundry.valet_deliver', entity: 'laundry_order', entityId: id, after: { orderNo: o.orderNo, posted, late, minutesLate: late ? -slaMinutesLeft(o.dueAt!, now) : 0 } });
      return { ...this.view(await this.load(id, tx)), posted };
    });
  }

  async cancel(id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const o = await this.load(id, tx, true);
      if (o.stream === 'CHAIN_INTERNAL_LINEN') throw new BadRequestException('Đồ vải nội bộ huỷ trên phiếu giao nhận đồ vải');
      const allowed = o.status === 'RECEIVED' ? this.canValet(u, o.sourcePropertyId) || this.canPlant(u, o.plantPropertyId) : OPEN_STATUSES.includes(o.status) && can(u, [Role.MANAGER], o.plantPropertyId);
      if (!allowed) throw new ForbiddenException(o.status === 'RECEIVED' ? 'Không có quyền huỷ phiếu này' : 'Phiếu đã vào giặt: chỉ quản lý xưởng huỷ được');
      if (!OPEN_STATUSES.includes(o.status)) throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_ORDER_CLOSED', message: 'Phiếu đã giao / huỷ' });
      await tx.laundryOrder.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: u.username, cancelReason: reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: o.plantPropertyId, action: 'laundry.cancel', entity: 'laundry_order', entityId: id, after: { orderNo: o.orderNo, from: o.status, reason: reason.trim() } });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------ khách sỉ

  clients(plant: string) {
    return this.prisma.laundryClient.findMany({ where: { plantPropertyId: plant }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] });
  }
  async createClient(plant: string, dto: LaundryClientDto, u: AuthUser) {
    if (!this.canPlant(u, plant)) throw new ForbiddenException('Cần quyền xưởng giặt (IV.LAUNDRY) tại cơ sở này');
    if (await this.prisma.laundryClient.findUnique({ where: { plantPropertyId_code: { plantPropertyId: plant, code: dto.code } } })) throw new ConflictException('Mã khách sỉ đã có');
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.laundryClient.create({ data: { plantPropertyId: plant, code: dto.code, name: dto.name.trim(), taxCode: dto.taxCode?.trim() || null, contactName: dto.contactName?.trim() || null, phone: dto.phone?.trim() || null, email: dto.email?.trim() || null, address: dto.address?.trim() || null, claimDays: dto.claimDays ?? claimDaysDefault(), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: plant, action: 'laundry.client_create', entity: 'laundry_client', entityId: c.id, after: { code: c.code, name: c.name } });
      return c;
    });
  }
  async patchClient(id: string, dto: LaundryClientPatchDto, u: AuthUser) {
    const c = await this.prisma.laundryClient.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có khách sỉ');
    if (!this.canPlant(u, c.plantPropertyId)) throw new ForbiddenException('Cần quyền xưởng giặt (IV.LAUNDRY)');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.laundryClient.update({ where: { id }, data: { name: dto.name?.trim(), contactName: dto.contactName, phone: dto.phone, email: dto.email, claimDays: dto.claimDays, isActive: dto.isActive } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.plantPropertyId, action: 'laundry.client_update', entity: 'laundry_client', entityId: id, before: { isActive: c.isActive, claimDays: c.claimDays }, after: dto });
      return n;
    });
  }

  // ------------------------------------------------------------ khiếu nại

  private async nextClaimNo(tx: Tx) {
    const prefix = `KN${ymVN()}-`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'laundry-claim:' + prefix}))`;
    const n = await tx.laundryClaim.count({ where: { claimNo: { startsWith: prefix } } });
    return `${prefix}${String(n + 1).padStart(4, '0')}`;
  }

  async claims(plant: string, status: string | undefined, u: AuthUser) {
    const rows = await this.prisma.laundryClaim.findMany({
      where: { order: { OR: [{ plantPropertyId: plant }, { sourcePropertyId: plant }] }, ...(status && ['OPEN', 'ACCEPTED', 'REJECTED', 'SETTLED'].includes(status) ? { status } : {}) },
      include: { order: { select: { id: true, orderNo: true, stream: true, plantPropertyId: true, sourcePropertyId: true, guestName: true, roomNumber: true, client: { select: { code: true, name: true } } } }, item: { select: { tag: true, description: true } } },
      orderBy: { openedAt: 'desc' }, take: 300,
    });
    return rows.filter((c) => this.canSee(u, c.order));
  }

  async openClaim(id: string, dto: ClaimDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const o = await this.load(id, tx, true);
      if (o.stream === 'CHAIN_INTERNAL_LINEN') throw new BadRequestException('Đồ vải nội bộ: hỏng / thiếu ghi trên phiếu giao nhận đồ vải');
      if (!this.canPlant(u, o.plantPropertyId) && !this.canValet(u, o.sourcePropertyId)) throw new ForbiddenException('Không có quyền với phiếu giặt này');
      if (o.status !== 'DELIVERED' || !o.deliveredAt) throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_ORDER_STATE', message: 'Chỉ mở khiếu nại cho phiếu đã giao' });
      const days = o.client?.claimDays ?? claimDaysDefault();
      if (Date.now() - o.deliveredAt.getTime() > days * 86400_000) throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_CLAIM_LATE', message: `Quá ${days} ngày kể từ khi giao, không nhận khiếu nại` });
      if (dto.itemId && !o.items.some((i) => i.id === dto.itemId)) throw new BadRequestException('Món không thuộc phiếu');
      const claimNo = await this.nextClaimNo(tx);
      const c = await tx.laundryClaim.create({ data: { claimNo, orderId: id, itemId: dto.itemId ?? null, kind: dto.kind, quantity: dto.quantity, description: dto.description.trim(), amountClaimed: dto.amountClaimed ? BigInt(dto.amountClaimed) : 0n, openedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: o.plantPropertyId, action: 'laundry.claim_open', entity: 'laundry_claim', entityId: c.id, after: { claimNo, orderNo: o.orderNo, kind: dto.kind, qty: dto.quantity, amountClaimed: c.amountClaimed } });
      this.rt?.emit([`property:${o.plantPropertyId}`], 'laundry.claim', { kind: 'laundry.claim', claimNo, orderNo: o.orderNo, severity: 'MEDIUM', title: `Khiếu nại giặt là ${claimNo} (${o.orderNo})` });
      return c;
    });
  }

  private async loadClaim(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM laundry_claims WHERE id = ${id}::uuid FOR UPDATE`;
    const c = await tx.laundryClaim.findUnique({ where: { id }, include: { order: { select: { orderNo: true, plantPropertyId: true } } } });
    if (!c) throw new NotFoundException('Không có khiếu nại');
    return c;
  }

  async decideClaim(id: string, dto: ClaimDecideDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.loadClaim(tx, id);
      if (!can(u, [Role.MANAGER], c.order.plantPropertyId) || !hasPerm(u, 'IV.LAUNDRY.CLAIM', c.order.plantPropertyId)) throw new ForbiddenException('Cần quyền quyết khiếu nại giặt là (IV.LAUNDRY.CLAIM)');
      if (c.status !== 'OPEN') throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_CLAIM_STATE', message: 'Khiếu nại đã có quyết định' });
      const amt = dto.decision === 'ACCEPTED' ? BigInt(dto.amountAccepted ?? '0') : null;
      if (dto.decision === 'ACCEPTED' && (!amt || amt <= 0n)) throw new BadRequestException('Ghi số tiền bồi thường chấp nhận');
      await tx.laundryClaim.update({ where: { id }, data: { status: dto.decision, decidedBy: u.username, decidedAt: new Date(), decisionNote: dto.note.trim(), amountAccepted: amt } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.order.plantPropertyId, action: 'laundry.claim_decide', entity: 'laundry_claim', entityId: id, after: { claimNo: c.claimNo, decision: dto.decision, amountAccepted: amt, note: dto.note.trim() }, sensitive: true });
      return { ok: true };
    });
  }

  async settleClaim(id: string, dto: ClaimSettleDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const c = await this.loadClaim(tx, id);
      if (!can(u, [Role.MANAGER, Role.ACCOUNTANT], c.order.plantPropertyId) || !hasPerm(u, 'IV.LAUNDRY.CLAIM', c.order.plantPropertyId)) throw new ForbiddenException('Cần quyền quyết khiếu nại giặt là (IV.LAUNDRY.CLAIM)');
      if (c.status !== 'ACCEPTED') throw new ConflictException({ statusCode: 409, code: 'LAUNDRY_CLAIM_STATE', message: 'Chỉ ghi đã bồi thường cho khiếu nại đã chấp nhận' });
      await tx.laundryClaim.update({ where: { id }, data: { status: 'SETTLED', settledBy: u.username, settledAt: new Date(), settlementRef: dto.settlementRef.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.order.plantPropertyId, action: 'laundry.claim_settle', entity: 'laundry_claim', entityId: id, after: { claimNo: c.claimNo, amount: c.amountAccepted, ref: dto.settlementRef.trim() }, sensitive: true });
      return { ok: true };
    });
  }

  /** Đồ khách quá hạn trả: đánh dấu một lần, báo xưởng và cơ sở của khách */
  async scanSla(now = new Date()) {
    const unlock = this.redis ? await this.redis.tryLock('laundry-sla-scan', 120_000) : null;
    if (this.redis && !unlock) return { busy: true, breached: 0 };
    try {
      const late = await this.prisma.laundryOrder.findMany({ where: { stream: 'GUEST_VALET_ITEMIZED', status: { in: OPEN_STATUSES }, dueAt: { lt: now }, slaBreachedAt: null }, take: 500 });
      for (const o of late) {
        const n = await this.prisma.laundryOrder.updateMany({ where: { id: o.id, slaBreachedAt: null }, data: { slaBreachedAt: now } });
        if (!n.count) continue;
        await this.audit.log(this.prisma, { actor: 'laundry-sla', propertyId: o.plantPropertyId, action: 'laundry.sla_breach', entity: 'laundry_order', entityId: o.id, after: { orderNo: o.orderNo, dueAt: o.dueAt, room: o.roomNumber } });
        const rooms = [...new Set([o.plantPropertyId, o.sourcePropertyId].filter((x): x is string => !!x))].map((p) => `property:${p}`);
        this.rt?.emit(rooms, 'laundry.sla', { kind: 'laundry.sla', orderNo: o.orderNo, room: o.roomNumber, severity: 'HIGH', title: `Đồ giặt phòng ${o.roomNumber ?? '-'} (${o.orderNo}) quá hạn trả` });
      }
      return { breached: late.length };
    } finally {
      await unlock?.();
    }
  }

  /** Bảng kê giao hàng khách sỉ theo tháng (để lập hoá đơn) */
  async statement(plant: string, clientId: string, month: string) {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException('Tháng dạng YYYY-MM');
    const from = new Date(`${month}-01T00:00:00+07:00`);
    const to = new Date(from.getTime());
    to.setUTCMonth(to.getUTCMonth() + 1);
    const orders = await this.prisma.laundryOrder.findMany({ where: { plantPropertyId: plant, clientId, stream: 'EXTERNAL_B2B_CLIENT', status: 'DELIVERED', deliveredAt: { gte: from, lt: to } }, include: { items: { orderBy: { seq: 'asc' } }, claims: true }, orderBy: { deliveredAt: 'asc' } });
    const amount = orders.reduce((a, o) => a + o.items.reduce((b, i) => b + i.unitPrice * BigInt(i.deliveredQty ?? 0), 0n), 0n);
    const compensation = orders.reduce((a, o) => a + o.claims.filter((c) => c.status === 'ACCEPTED' || c.status === 'SETTLED').reduce((b, c) => b + (c.amountAccepted ?? 0n), 0n), 0n);
    return { month, orders, amount, compensation, net: amount - compensation, note: `Thành tiền theo số giao × đơn giá: ${vnd(amount)} ₫; bồi thường đã chấp nhận ${vnd(compensation)} ₫` };
  }
}

@Controller()
export class LaundryOrdersController {
  constructor(private readonly svc: LaundryOrdersService) {}

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/laundry/orders')
  list(@Param('propertyId') pid: string, @Query('stream') stream: string | undefined, @Query('status') status: string | undefined, @Query('q') q: string | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.list(pid, { stream, status, q }, u);
  }
  @Allow(VIEW, 'any')
  @Get('laundry/orders/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.get(id, u);
  }
  @Allow(VALET, 'param:propertyId')
  @Perm('HK.VALET')
  @Post('properties/:propertyId/laundry/valet-orders')
  createValet(@Param('propertyId') pid: string, @Body() dto: ValetOrderDto, @CurrentUser() u: AuthUser) {
    return this.svc.createValet(pid, dto, u);
  }
  @Allow(PLANT, 'param:propertyId')
  @Perm('IV.LAUNDRY')
  @Post('properties/:propertyId/laundry/b2b-orders')
  createB2b(@Param('propertyId') pid: string, @Body() dto: B2bOrderDto, @CurrentUser() u: AuthUser) {
    return this.svc.createB2b(pid, dto, u);
  }
  @Allow(VIEW, 'any')
  @Post('laundry/orders/:id/items/:itemId/photo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: mediaMaxBytes() } }))
  photo(@Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.photo(id, itemId, file, u);
  }
  @Allow(VIEW, 'any')
  @Sensitive()
  @Get('laundry/orders/:id/files/:mediaId')
  async file(@Param('id', ParseUUIDPipe) id: string, @Param('mediaId', ParseUUIDPipe) mediaId: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.photoFile(id, mediaId, u);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(f.data);
  }
  @Allow(PLANT, 'any')
  @Perm('IV.LAUNDRY')
  @Post('laundry/orders/:id/process')
  @HttpCode(200)
  process(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ProcessDto, @CurrentUser() u: AuthUser) {
    return this.svc.process(id, dto, u);
  }
  @Allow(PLANT, 'any')
  @Perm('IV.LAUNDRY')
  @Post('laundry/orders/:id/ready')
  @HttpCode(200)
  ready(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.ready(id, u);
  }
  @Allow(VIEW, 'any')
  @Post('laundry/orders/:id/deliver')
  @HttpCode(200)
  deliver(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DeliverDto, @CurrentUser() u: AuthUser) {
    return this.svc.deliver(id, dto, u);
  }
  @Allow(VIEW, 'any')
  @Post('laundry/orders/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelDto, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(id, dto.reason, u);
  }
  @Allow(VALET, 'param:propertyId')
  @Perm('HK.VALET')
  @Get('properties/:propertyId/laundry/in-house')
  inHouse(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.inHouse(pid, u);
  }
  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/laundry/clients')
  clients(@Param('propertyId') pid: string) {
    return this.svc.clients(pid);
  }
  @Allow(PLANT, 'param:propertyId')
  @Perm('IV.LAUNDRY')
  @Post('properties/:propertyId/laundry/clients')
  createClient(@Param('propertyId') pid: string, @Body() dto: LaundryClientDto, @CurrentUser() u: AuthUser) {
    return this.svc.createClient(pid, dto, u);
  }
  @Allow(PLANT, 'any')
  @Perm('IV.LAUNDRY')
  @Patch('laundry/clients/:id')
  patchClient(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LaundryClientPatchDto, @CurrentUser() u: AuthUser) {
    return this.svc.patchClient(id, dto, u);
  }
  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/laundry/claims')
  claims(@Param('propertyId') pid: string, @Query('status') status: string | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.claims(pid, status, u);
  }
  @Allow(VIEW, 'any')
  @Post('laundry/orders/:id/claims')
  openClaim(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ClaimDto, @CurrentUser() u: AuthUser) {
    return this.svc.openClaim(id, dto, u);
  }
  @Allow([Role.MANAGER], 'any')
  @Perm('IV.LAUNDRY.CLAIM')
  @Post('laundry/claims/:id/decide')
  @HttpCode(200)
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ClaimDecideDto, @CurrentUser() u: AuthUser) {
    return this.svc.decideClaim(id, dto, u);
  }
  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Perm('IV.LAUNDRY.CLAIM')
  @Post('laundry/claims/:id/settle')
  @HttpCode(200)
  settle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ClaimSettleDto, @CurrentUser() u: AuthUser) {
    return this.svc.settleClaim(id, dto, u);
  }
  @Allow([...PLANT, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/laundry/clients/:clientId/statement')
  statement(@Param('propertyId') pid: string, @Param('clientId', ParseUUIDPipe) clientId: string, @Query('month') month: string) {
    return this.svc.statement(pid, clientId, month);
  }
}
