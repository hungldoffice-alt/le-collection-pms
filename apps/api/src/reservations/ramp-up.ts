import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Param, Put, Query } from '@nestjs/common';
import { ReservationStatus, RoomNightKind, Role } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { addDays, fmtDate, fromDbDate, nightsBetween, rampCap, rampStagesError, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';

/** Phase 164: bật mặc định; 'off' = có giai đoạn cũng không chặn bán */
export const rampGuardOn = () => (process.env.RAMP_GUARD ?? 'on').toLowerCase() !== 'off';
const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;

class StageDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) capPct!: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
export class RampStagesDto {
  @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => StageDto) stages!: StageDto[];
}

/**
 * Kiểm trần mở bán dần sau khi giữ phòng (gọi trong InventoryService.hold, cùng transaction): mỗi đêm của đặt phòng, số phòng đã bán
 * (chiếm dụng thật, không tính khoá ảo của căn nguyên) không vượt phần trăm phòng đang dùng của giai đoạn. Khoá tư vấn theo cơ sở để
 * hai đặt phòng cùng lúc không cùng vượt.
 */
export async function assertRampTx(tx: Tx, propertyId: string, nights: IsoDate[], reservationRoomId?: string) {
  if (!rampGuardOn() || !nights.length) return;
  // đổi phòng cho khách đang ở không bị chặn (đêm đã bán từ trước)
  if (reservationRoomId) {
    const rr = await tx.reservationRoom.findUnique({ where: { id: reservationRoomId }, select: { reservation: { select: { status: true } } } });
    if (rr?.reservation.status === ReservationStatus.CHECKED_IN) return;
  }
  const stages = await tx.propertyRampStage.findMany({ where: { propertyId }, select: { fromDate: true, capPct: true } });
  if (!stages.length) return;
  const st = stages.map((s) => ({ fromDate: fromDbDate(s.fromDate), capPct: s.capPct }));
  const capped = nights.filter((n) => rampCap(st, n, 1_000_000) !== null);
  if (!capped.length) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ramp:' + propertyId}))`;
  const rooms = await tx.room.count({ where: { propertyId, isActive: true } });
  const sold = await tx.roomNight.groupBy({ by: ['night'], where: { propertyId, kind: RoomNightKind.OCCUPIED, night: { in: capped.map(toDbDate) } }, _count: true });
  for (const s of sold) {
    const night = fromDbDate(s.night);
    const cap = rampCap(st, night, rooms);
    if (cap !== null && s._count > cap) {
      const pct = [...st].filter((x) => x.fromDate <= night).sort((a, b) => (a.fromDate < b.fromDate ? 1 : -1))[0]?.capPct;
      throw new ConflictException({ statusCode: 409, code: 'RAMP_CAP_EXCEEDED', message: `Đêm ${fmtDate(night)} đang mở bán dần ${pct}% (tối đa ${cap}/${rooms} phòng): đã đủ phòng bán` });
    }
  }
}

/** Có giai đoạn dưới 100% áp cho khoảng đêm (không bán vượt khi đang mở bán dần) */
export async function rampActiveTx(db: Tx | PrismaService, propertyId: string, from: IsoDate, to: IsoDate) {
  if (!rampGuardOn()) return false;
  const stages = await db.propertyRampStage.findMany({ where: { propertyId }, select: { fromDate: true, capPct: true } });
  if (!stages.length) return false;
  const st = stages.map((s) => ({ fromDate: fromDbDate(s.fromDate), capPct: s.capPct }));
  return nightsBetween(from, to).some((n) => rampCap(st, n, 1_000_000) !== null);
}

@Injectable()
export class RampUpService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Giai đoạn và đường cong 8 tuần tới: trần, đã bán từng đêm */
  private async bd(pid: string) {
    const p = await this.prisma.property.findUnique({ where: { id: pid }, select: { businessDate: true } });
    return p ? fromDbDate(p.businessDate) : todayVN();
  }

  async view(pid: string, from?: string) {
    const start = (from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : await this.bd(pid)) as IsoDate;
    const end = addDays(start, 56);
    const [stages, rooms, sold] = await Promise.all([
      this.prisma.propertyRampStage.findMany({ where: { propertyId: pid }, orderBy: { fromDate: 'asc' } }),
      this.prisma.room.count({ where: { propertyId: pid, isActive: true } }),
      this.prisma.roomNight.groupBy({ by: ['night'], where: { propertyId: pid, kind: RoomNightKind.OCCUPIED, night: { gte: toDbDate(start), lt: toDbDate(end) } }, _count: true }),
    ]);
    const st = stages.map((s) => ({ fromDate: fromDbDate(s.fromDate), capPct: s.capPct }));
    const soldBy = new Map(sold.map((s) => [fromDbDate(s.night), s._count]));
    return {
      guardOn: rampGuardOn(),
      rooms,
      stages: stages.map((s) => ({ ...s, fromDate: fromDbDate(s.fromDate) })),
      nights: nightsBetween(start, end).map((n) => ({ date: n, cap: rampCap(st, n, rooms), sold: soldBy.get(n) ?? 0 })),
    };
  }

  /** Thay bộ giai đoạn: giai đoạn đã bắt đầu trước ngày kinh doanh giữ nguyên (không sửa lùi) */
  async put(pid: string, dto: RampStagesDto, u: AuthUser) {
    const stages = dto.stages.map((s) => ({ fromDate: s.fromDate, capPct: s.capPct, note: s.note?.trim() || null }));
    if (stages.length) {
      const err = rampStagesError(stages);
      if (err) throw new BadRequestException(err);
    }
    // "đã bắt đầu" tính theo ngày kinh doanh của cơ sở (đêm bán phòng)
    const today = await this.bd(pid);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ramp:' + pid}))`;
      const old = await tx.propertyRampStage.findMany({ where: { propertyId: pid } });
      for (const o of old.filter((x) => fromDbDate(x.fromDate) < today)) {
        const keep = stages.find((s) => s.fromDate === fromDbDate(o.fromDate));
        if (!keep || keep.capPct !== o.capPct) throw new ConflictException({ statusCode: 409, code: 'RAMP_PAST_LOCKED', message: `Giai đoạn từ ${fmtDate(fromDbDate(o.fromDate))} đã bắt đầu: không sửa, không xoá` });
      }
      if (stages.some((s) => s.fromDate < today && !old.some((o) => fromDbDate(o.fromDate) === s.fromDate))) throw new BadRequestException('Không thêm giai đoạn bắt đầu trong quá khứ');
      await tx.propertyRampStage.deleteMany({ where: { propertyId: pid, fromDate: { gte: toDbDate(today) } } });
      const fresh = stages.filter((s) => s.fromDate >= today);
      if (fresh.length) await tx.propertyRampStage.createMany({ data: fresh.map((s) => ({ propertyId: pid, fromDate: toDbDate(s.fromDate as IsoDate), capPct: s.capPct, note: s.note, createdBy: u.username })) });
      await this.audit.log(tx, { actor: u.username, propertyId: pid, action: 'ramp.stages', entity: 'property', entityId: pid, before: { stages: old.map((o) => ({ fromDate: fromDbDate(o.fromDate), capPct: o.capPct })) }, after: { stages } });
      return { ok: true };
    });
  }
}

@Controller('properties/:propertyId/ramp-up')
export class RampUpController {
  constructor(private readonly svc: RampUpService) {}

  @Allow([Role.MANAGER, Role.SALES, Role.FRONT_OFFICE, Role.HR], 'param:propertyId')
  @Get()
  view(@Param('propertyId') pid: string, @Query('from') from?: string) {
    return this.svc.view(pid, from);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('RM.RAMP')
  @Put()
  put(@Param('propertyId') pid: string, @Body() dto: RampStagesDto, @CurrentUser() u: AuthUser) {
    return this.svc.put(pid, dto, u);
  }
}
