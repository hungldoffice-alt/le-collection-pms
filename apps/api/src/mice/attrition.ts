import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { BeoCategory, EventStatus, FolioStatus, Property, Role } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import {
  ATTRITION_ALLOWABLE_BP_DEFAULT, addDays, attritionCalc, attritionSchedule, dueMilestones, fromDbDate, parseMilestoneDays, toDbDate, weightedBlockRate, type IsoDate,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';

const SALES = [Role.SALES, Role.MANAGER];
const VIEW = [Role.SALES, Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE];
const CATERING: BeoCategory[] = [BeoCategory.FOOD, BeoCategory.BEVERAGE, BeoCategory.ALCOHOL];
const vnd = (n: bigint) => n.toLocaleString('vi-VN');
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const defaultMilestoneDays = () => parseMilestoneDays(process.env.GROUP_ATTRITION_MILESTONES);
export const defaultAllowableBp = () => {
  const n = Number(process.env.GROUP_ATTRITION_ALLOWABLE_BP ?? ATTRITION_ALLOWABLE_BP_DEFAULT);
  return Number.isInteger(n) && n >= 0 && n <= 5000 ? n : ATTRITION_ALLOWABLE_BP_DEFAULT;
};

export class AttritionTermsDto {
  /** bỏ trống = tổng phòng-đêm của khối phòng hiện tại */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) contractedRoomNights?: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(5000) allowableBp!: number;
  @IsOptional() @Matches(/^\d{1,13}$/) minCatering?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(5000) cateringAllowableBp?: number;
  /** bỏ trống = giá đoàn bình quân của khối phòng */
  @IsOptional() @Matches(/^\d{1,12}$/) penaltyRate?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) @Max(365, { each: true }) milestoneDays?: number[];
  @IsOptional() @IsString() @MaxLength(80) contractRef?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** Đêm phòng đoàn đã có khách đặt: đêm OCCUPIED của các đặt phòng gắn sự kiện (huỷ / trả sớm tự trừ) */
async function pickedRoomNightsTx(tx: Tx | PrismaService, eventId: string): Promise<number> {
  const [r] = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM room_nights rn
      JOIN reservation_rooms rr ON rr.id = rn.reservation_room_id
      JOIN reservations r ON r.id = rr.reservation_id
     WHERE r.event_id = ${eventId}::uuid AND rn.kind = 'OCCUPIED'`;
  return r?.n ?? 0;
}
/** Doanh thu ăn uống theo BEO (buổi chưa huỷ, đồ ăn / đồ uống / rượu), đã gồm phí phục vụ và VAT */
async function cateringActualTx(tx: Tx | PrismaService, eventId: string): Promise<bigint> {
  const items = await tx.eventItem.findMany({ where: { category: { in: CATERING }, session: { eventId, cancelled: false } }, select: { unitPrice: true, quantity: true } });
  return items.reduce((a, i) => a + i.unitPrice * BigInt(i.quantity), 0n);
}
async function outstandingRoomsTx(tx: Tx | PrismaService, eventId: string, bd: IsoDate): Promise<number> {
  const [r] = await tx.$queryRaw<{ n: number }[]>`
    SELECT coalesce(sum(greatest(b.rooms - (
      SELECT count(*) FROM room_nights rn JOIN reservation_rooms rr ON rr.id = rn.reservation_room_id JOIN reservations r ON r.id = rr.reservation_id JOIN rooms ro ON ro.id = rn.room_id
       WHERE r.event_id = b.event_id AND ro.room_type_id = b.room_type_id AND rn.night = b.night AND rn.kind = 'OCCUPIED'), 0)), 0)::int AS n
      FROM event_room_blocks b WHERE b.event_id = ${eventId}::uuid AND b.night >= ${toDbDate(bd)}::date`;
  return r?.n ?? 0;
}

/**
 * Phase 153: soát hụt phòng / ăn uống ở các mốc đến hạn của mọi sự kiện đã chốt có điều khoản, tại ngày kinh doanh của cơ sở.
 * Chạy trong giao dịch Night Audit (bước 2, sau khi ghi BEO) hoặc soát tay; mỗi mốc soát một lần (UNIQUE event + mốc).
 * Phí phạt chỉ ghi phần tăng thêm so với các mốc trước, vào folio tổng, bộ phận Phí huỷ / không đến (711, không VAT).
 * Mốc trùng ngày nhả khối phòng ghi phí trước, phòng chưa đặt được nhả từ ngày kinh doanh sau (block_cutoff có sẵn).
 */
export async function attritionNightTx(tx: Tx, folio: FolioService, audit: AuditService, prop: Property, actor: string, eventId?: string) {
  const bd = fromDbDate(prop.businessDate) as IsoDate;
  const events = await tx.event.findMany({
    where: { propertyId: prop.id, status: EventStatus.DEFINITE, folioId: { not: null }, attritionTerms: { isNot: null }, startDate: { gte: toDbDate(bd) }, ...(eventId ? { id: eventId } : {}) },
    include: { attritionTerms: true, attritionReviews: { select: { milestone: true, roomCharged: true, cateringCharged: true } }, folio: { select: { id: true, status: true } } },
    orderBy: { startDate: 'asc' },
  });
  let reviewed = 0;
  let charged = 0n;
  for (const e of events) {
    const t = e.attritionTerms!;
    const start = fromDbDate(e.startDate) as IsoDate;
    const cutoff = e.blockCutoff ? (fromDbDate(e.blockCutoff) as IsoDate) : null;
    const schedule = attritionSchedule(start, t.milestoneDays, cutoff);
    const due = dueMilestones(schedule, bd, e.attritionReviews.map((r) => r.milestone), start);
    if (!due.length) continue;
    let roomCharged = e.attritionReviews.reduce((a, r) => a + r.roomCharged, 0n);
    let cateringCharged = e.attritionReviews.reduce((a, r) => a + r.cateringCharged, 0n);
    const [picked, cateringActual, outstanding] = await Promise.all([pickedRoomNightsTx(tx, e.id), cateringActualTx(tx, e.id), outstandingRoomsTx(tx, e.id, bd)]);
    for (const m of due) {
      const c = attritionCalc(
        { contractedRoomNights: t.contractedRoomNights, allowableBp: t.allowableBp, minCatering: t.minCatering, cateringAllowableBp: t.cateringAllowableBp, penaltyRate: t.penaltyRate },
        { pickedRoomNights: picked, cateringActual, roomCharged, cateringCharged },
      );
      const open = e.folio?.status === FolioStatus.OPEN;
      let roomLineId: string | null = null;
      let cateringLineId: string | null = null;
      let roomPosted = 0n;
      let cateringPosted = 0n;
      if (open && c.roomDelta > 0n) {
        const l = await folio.chargeTx(tx, {
          folioId: e.folio!.id, property: prop, department: 'CANCEL_FEE', gross: c.roomDelta,
          description: `${e.code} phạt hụt phòng mốc ${m.label}: cam kết ${t.contractedRoomNights} đêm, được hụt ${t.allowableBp / 100}% (bảo đảm ${c.guaranteedRoomNights}), đã đặt ${picked}, hụt ${c.shortfallRoomNights} × ${vnd(t.penaltyRate)} ₫${roomCharged > 0n ? `, trừ ${vnd(roomCharged)} ₫ đã ghi` : ''}`.slice(0, 500),
          sourceKey: `ATTR:${e.id}:${m.code}:R`, actor,
        });
        roomLineId = l.id;
        roomPosted = c.roomDelta;
      }
      if (open && c.cateringDelta > 0n) {
        const l = await folio.chargeTx(tx, {
          folioId: e.folio!.id, property: prop, department: 'CANCEL_FEE', gross: c.cateringDelta,
          description: `${e.code} bù doanh thu ăn uống tối thiểu mốc ${m.label}: cam kết ${vnd(t.minCatering)} ₫ (bảo đảm ${vnd(c.cateringGuaranteed)} ₫), theo BEO ${vnd(cateringActual)} ₫${cateringCharged > 0n ? `, trừ ${vnd(cateringCharged)} ₫ đã ghi` : ''}`.slice(0, 500),
          sourceKey: `ATTR:${e.id}:${m.code}:C`, actor,
        });
        cateringLineId = l.id;
        cateringPosted = c.cateringDelta;
      }
      const releasesBlock = !!cutoff && m.date === cutoff;
      const rv = await tx.eventAttritionReview.create({
        data: {
          eventId: e.id, propertyId: prop.id, milestone: m.code, reviewDate: toDbDate(bd), contractedRoomNights: t.contractedRoomNights, guaranteedRoomNights: c.guaranteedRoomNights,
          pickedRoomNights: picked, shortfallRoomNights: c.shortfallRoomNights, penaltyRate: t.penaltyRate, roomPenaltyTotal: c.roomPenaltyTotal, roomCharged: roomPosted,
          cateringGuaranteed: c.cateringGuaranteed, cateringActual, cateringShortfall: c.cateringShortfall, cateringCharged: cateringPosted, roomLineId, cateringLineId,
          outstandingRooms: outstanding, releasesBlock, note: !open && (c.roomDelta > 0n || c.cateringDelta > 0n) ? 'Folio tổng đã đóng: chưa ghi được phí, kế toán lập hoá đơn công nợ riêng' : null, actor,
        },
      });
      await audit.log(tx, {
        actor, propertyId: prop.id, action: 'event.attrition_review', entity: 'event', entityId: e.id,
        after: { reviewId: rv.id, milestone: m.code, picked, guaranteed: c.guaranteedRoomNights, shortfall: c.shortfallRoomNights, roomCharged: roomPosted, cateringActual, cateringCharged: cateringPosted, outstandingRooms: outstanding, releasesBlock },
      });
      roomCharged += roomPosted;
      cateringCharged += cateringPosted;
      charged += roomPosted + cateringPosted;
      reviewed++;
    }
  }
  return { reviewed, charged };
}

@Injectable()
export class AttritionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly audit: AuditService,
  ) {}

  private async event(id: string) {
    const e = await this.prisma.event.findUnique({ where: { id }, include: { attritionTerms: true, blocks: { select: { rooms: true, rate: true, night: true } }, property: { select: { businessDate: true } } } });
    if (!e) throw new NotFoundException('Không có sự kiện');
    return e;
  }

  async view(id: string) {
    const e = await this.event(id);
    const bd = fromDbDate(e.property.businessDate) as IsoDate;
    const start = fromDbDate(e.startDate) as IsoDate;
    const t = e.attritionTerms;
    const blockNights = e.blocks.reduce((a, b) => a + b.rooms, 0);
    const blockRate = weightedBlockRate(e.blocks);
    const [picked, cateringActual, outstanding, reviews] = await Promise.all([
      pickedRoomNightsTx(this.prisma, id), cateringActualTx(this.prisma, id), outstandingRoomsTx(this.prisma, id, bd),
      this.prisma.eventAttritionReview.findMany({ where: { eventId: id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const cutoff = e.blockCutoff ? (fromDbDate(e.blockCutoff) as IsoDate) : null;
    const schedule = attritionSchedule(start, t?.milestoneDays ?? defaultMilestoneDays(), cutoff);
    const roomCharged = reviews.reduce((a, r) => a + r.roomCharged, 0n);
    const cateringCharged = reviews.reduce((a, r) => a + r.cateringCharged, 0n);
    const projection = t ? attritionCalc({ contractedRoomNights: t.contractedRoomNights, allowableBp: t.allowableBp, minCatering: t.minCatering, cateringAllowableBp: t.cateringAllowableBp, penaltyRate: t.penaltyRate }, { pickedRoomNights: picked, cateringActual, roomCharged, cateringCharged }) : null;
    return {
      event: { id: e.id, code: e.code, name: e.name, status: e.status, propertyId: e.propertyId, startDate: start, endDate: fromDbDate(e.endDate), blockCutoff: cutoff, hasFolio: !!e.folioId },
      businessDate: bd,
      terms: t,
      defaults: { contractedRoomNights: blockNights, penaltyRate: blockRate, allowableBp: defaultAllowableBp(), milestoneDays: defaultMilestoneDays() },
      current: { picked, cateringActual, outstanding, blockNights },
      projection,
      schedule: schedule.map((m) => ({ ...m, review: reviews.find((r) => r.milestone === m.code) ?? null, due: m.date <= bd })),
      reviews,
      charged: { room: roomCharged, catering: cateringCharged },
      locked: reviews.length > 0,
    };
  }

  async setTerms(id: string, dto: AttritionTermsDto, u: AuthUser) {
    const e = await this.event(id);
    if (e.status === EventStatus.CANCELLED || e.status === EventStatus.LOST || e.status === EventStatus.COMPLETED) throw new ConflictException({ statusCode: 409, code: 'ATTRITION_EVENT_CLOSED', message: 'Sự kiện đã huỷ / mất / hoàn tất' });
    if (await this.prisma.eventAttritionReview.count({ where: { eventId: id } })) throw new ConflictException({ statusCode: 409, code: 'ATTRITION_LOCKED', message: 'Đã có mốc soát hụt: điều khoản bị khoá, thay đổi bằng phụ lục hợp đồng và điều chỉnh trên folio' });
    const blockNights = e.blocks.reduce((a, b) => a + b.rooms, 0);
    const contracted = dto.contractedRoomNights ?? blockNights;
    if (contracted < 1) throw new BadRequestException('Khai khối phòng hoặc số đêm phòng cam kết trước');
    const penaltyRate = dto.penaltyRate ? BigInt(dto.penaltyRate) : weightedBlockRate(e.blocks);
    if (penaltyRate <= 0n) throw new BadRequestException('Ghi giá phạt mỗi đêm phòng (khối phòng chưa có giá)');
    const days = dto.milestoneDays?.length ? [...new Set(dto.milestoneDays)].sort((a, b) => b - a) : defaultMilestoneDays();
    const start = fromDbDate(e.startDate) as IsoDate;
    const bd = fromDbDate(e.property.businessDate) as IsoDate;
    if (start <= bd) throw new ConflictException({ statusCode: 409, code: 'ATTRITION_EVENT_STARTED', message: 'Sự kiện đã bắt đầu, không đặt điều khoản hụt phòng' });
    const data = {
      contractedRoomNights: contracted, allowableBp: dto.allowableBp, minCatering: dto.minCatering ? BigInt(dto.minCatering) : 0n, cateringAllowableBp: dto.cateringAllowableBp ?? 0,
      penaltyRate, milestoneDays: days, contractRef: dto.contractRef?.trim() || null, note: dto.note?.trim() || null,
    };
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.eventAttritionTerms.findUnique({ where: { eventId: id } });
      const t = before
        ? await tx.eventAttritionTerms.update({ where: { eventId: id }, data: { ...data, updatedBy: u.username } })
        : await tx.eventAttritionTerms.create({ data: { ...data, eventId: id, createdBy: u.username } });
      // Không có hạn nhả khối phòng: nhả ở mốc cuối (sau khi soát và ghi phí)
      let cutoffSet: string | null = null;
      if (!e.blockCutoff) {
        cutoffSet = addDays(start, -Math.min(...days));
        await tx.event.update({ where: { id }, data: { blockCutoff: toDbDate(cutoffSet as IsoDate) } });
      }
      await this.audit.log(tx, {
        actor: u.username, propertyId: e.propertyId, action: before ? 'event.attrition_terms_update' : 'event.attrition_terms_create', entity: 'event', entityId: id,
        before: before ? { contracted: before.contractedRoomNights, allowableBp: before.allowableBp, minCatering: before.minCatering, penaltyRate: before.penaltyRate, milestoneDays: before.milestoneDays } : undefined,
        after: { contracted, allowableBp: dto.allowableBp, minCatering: data.minCatering, cateringAllowableBp: data.cateringAllowableBp, penaltyRate, milestoneDays: days, blockCutoffSet: cutoffSet },
      });
      return { ...t, blockCutoffSet: cutoffSet };
    });
  }

  /** Soát ngay các mốc đã đến hạn (cùng cách Night Audit; mốc chưa đến không soát trước) */
  async reviewNow(id: string, u: AuthUser) {
    const e = await this.event(id);
    return this.prisma.$transaction(async (tx) => {
      const prop = await lockPropertyShared(tx, e.propertyId);
      const r = await attritionNightTx(tx, this.folio, this.audit, prop, u.username, id);
      if (!r.reviewed) {
        const bd = fromDbDate(prop.businessDate) as IsoDate;
        if (!e.attritionTerms) throw new ConflictException({ statusCode: 409, code: 'ATTRITION_NO_TERMS', message: 'Sự kiện chưa có điều khoản hụt phòng' });
        if (e.status !== EventStatus.DEFINITE || !e.folioId) throw new ConflictException({ statusCode: 409, code: 'ATTRITION_NOT_DEFINITE', message: 'Chỉ soát sự kiện đã chốt (có folio tổng)' });
        return { ...r, message: `Chưa có mốc nào đến hạn ở ngày kinh doanh ${dmy(bd)}` };
      }
      return r;
    });
  }
}

@Controller()
export class AttritionController {
  constructor(private readonly svc: AttritionService) {}

  @Allow(VIEW, 'event')
  @Get('events/:id/attrition')
  view(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.view(id);
  }

  @Allow(SALES, 'event')
  @Put('events/:id/attrition')
  @Perm('SM.ATTRITION')
  setTerms(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AttritionTermsDto, @CurrentUser() u: AuthUser) {
    return this.svc.setTerms(id, dto, u);
  }

  @Allow([Role.MANAGER], 'event')
  @Post('events/:id/attrition/review')
  @HttpCode(200)
  @Perm('SM.ATTRITION')
  review(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.reviewNow(id, u);
  }
}
