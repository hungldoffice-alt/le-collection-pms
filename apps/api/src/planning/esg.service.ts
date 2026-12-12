import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ReservationStatus } from '@lc/db';
import { addDays, fromDbDate, nightsBetween, perGuestNight, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { EcoOptInDto } from './dto';

const num = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
/** Hệ số quy đổi do chủ đầu tư / kỹ thuật đặt; 0 = chưa đặt thì báo cáo không ước tính phần đó */
export const esgCfg = () => ({
  bottlesPerWaterUnit: num(process.env.ESG_BOTTLES_PER_WATER_UNIT),
  linenReuseWaterL: num(process.env.ESG_LINEN_REUSE_WATER_L),
  linenReuseKwh: num(process.env.ESG_LINEN_REUSE_KWH),
  skipServiceWaterL: num(process.env.ESG_SKIP_SERVICE_WATER_L),
  skipServiceKwh: num(process.env.ESG_SKIP_SERVICE_KWH),
  gridKgCo2PerKwh: num(process.env.ESG_GRID_KG_CO2_PER_KWH),
});

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Phase 75: báo cáo phát triển bền vững (ESG) theo cơ sở và kỳ.
 * Số liệu gốc: chỉ số đồng hồ điện / nước (utility_readings), mẻ nước đóng chai (production_batches), đêm khách (room_nights),
 * khách chọn sống xanh (eco_opt_ins). Các ước tính tiết kiệm chỉ tính khi hệ số ESG_* đã được đặt.
 */
@Injectable()
export class EsgService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async report(propertyId: string, from: IsoDate, to: IsoDate) {
    if (to < from) throw new BadRequestException('Đến ngày trước từ ngày');
    if (nightsBetween(from, addDays(to, 1)).length > 400) throw new BadRequestException('Tối đa 400 ngày');
    const cfg = esgCfg();
    const f = toDbDate(from), t = toDbDate(to);
    const [[gn], util, plastic, eco] = await Promise.all([
      this.prisma.$queryRaw<{ room_nights: number; guest_nights: Prisma.Decimal | null }[]>`
        SELECT count(*)::int AS room_nights,
               sum((r.adults + r.children)::numeric / GREATEST((SELECT count(*) FROM reservation_rooms x WHERE x.reservation_id = r.id), 1)) AS guest_nights
          FROM room_nights rn
          JOIN reservation_rooms rr ON rr.id = rn.reservation_room_id
          JOIN reservations r ON r.id = rr.reservation_id
          JOIN rooms ro ON ro.id = rn.room_id
         WHERE rn.property_id = ${propertyId} AND rn.kind = 'OCCUPIED' AND ro.kind <> 'WHOLE_VILLA'
           AND rn.night >= ${f}::date AND rn.night <= ${t}::date`,
      this.prisma.utilityReading.groupBy({ by: ['meter'], where: { propertyId, readingDate: { gte: f, lte: t } }, _sum: { usage: true, amount: true } }),
      this.prisma.$queryRaw<{ batches: number; output: Prisma.Decimal | null; bottles: Prisma.Decimal | null; unset: number }[]>`
        SELECT count(*)::int AS batches, sum(output_qty) AS output,
               sum(output_qty * COALESCE(plastic_avoided_per_unit, ${cfg.bottlesPerWaterUnit})) AS bottles,
               count(*) FILTER (WHERE plastic_avoided_per_unit IS NULL)::int AS unset
          FROM production_batches
         WHERE property_id = ${propertyId} AND plant = 'WATER' AND run_date >= ${f}::date AND run_date <= ${t}::date`,
      this.prisma.ecoOptIn.groupBy({ by: ['kind'], where: { propertyId, night: { gte: f, lte: t } }, _count: { _all: true } }),
    ]);
    const guestNights = r3(Number(gn?.guest_nights ?? 0));
    const roomNights = gn?.room_nights ?? 0;
    const use = (m: string) => Number(util.find((u) => u.meter === m)?._sum.usage ?? 0);
    const kwh = use('ELECTRIC'), water = use('WATER');
    const linen = eco.find((e) => e.kind === 'LINEN_REUSE')?._count._all ?? 0;
    const skip = eco.find((e) => e.kind === 'SKIP_SERVICE')?._count._all ?? 0;
    const p = plastic[0];
    const savedWaterL = linen * cfg.linenReuseWaterL + skip * cfg.skipServiceWaterL;
    const savedKwh = linen * cfg.linenReuseKwh + skip * cfg.skipServiceKwh;
    return {
      period: { from, to },
      config: cfg,
      occupancy: { roomNights, guestNights },
      energy: { kwh: r3(kwh), kwhPerGuestNight: perGuestNight(kwh, guestNights), kwhPerOccRoom: perGuestNight(kwh, roomNights), co2Kg: cfg.gridKgCo2PerKwh ? r3(kwh * cfg.gridKgCo2PerKwh) : null },
      water: { m3: r3(water), m3PerGuestNight: perGuestNight(water, guestNights), litresPerGuestNight: perGuestNight(water * 1000, guestNights) },
      plastic: { batches: p?.batches ?? 0, waterOutput: r3(Number(p?.output ?? 0)), bottlesAvoided: Math.floor(Number(p?.bottles ?? 0)), batchesWithoutFactor: p?.unset ?? 0, factorMissing: !cfg.bottlesPerWaterUnit && (p?.unset ?? 0) > 0 },
      ecoOptIn: {
        linenReuse: linen,
        skipService: skip,
        optInRate: roomNights ? r3((linen + skip) / roomNights) : null,
        savedWaterL: r3(savedWaterL),
        savedKwh: r3(savedKwh),
        estimated: !!(cfg.linenReuseWaterL || cfg.linenReuseKwh || cfg.skipServiceWaterL || cfg.skipServiceKwh),
      },
    };
  }

  async optIns(propertyId: string, night?: string) {
    const bd = night ? (night as IsoDate) : fromDbDate((await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } })).businessDate);
    const rows = await this.prisma.ecoOptIn.findMany({ where: { propertyId, night: toDbDate(bd) }, orderBy: { createdAt: 'asc' } });
    const res = await this.prisma.reservation.findMany({ where: { id: { in: rows.map((r) => r.reservationId) } }, select: { id: true, code: true, rooms: { select: { room: { select: { number: true } } } } } });
    const by = new Map(res.map((r) => [r.id, r]));
    return { night: bd, items: rows.map((r) => ({ id: r.id, kind: r.kind, night: fromDbDate(r.night), reservation: by.get(r.reservationId)?.code, rooms: by.get(r.reservationId)?.rooms.map((x) => x.room.number) ?? [], createdBy: r.createdBy, createdAt: r.createdAt })) };
  }

  /** Phòng đang có khách ở (để buồng phòng / lễ tân chọn khi ghi lựa chọn sống xanh) */
  async inHouse(propertyId: string) {
    const rows = await this.prisma.reservation.findMany({ where: { propertyId, status: ReservationStatus.CHECKED_IN }, select: { id: true, code: true, guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } } }, orderBy: { code: 'asc' }, take: 500 });
    return rows.map((r) => ({ id: r.id, code: r.code, guest: r.guest.fullName, rooms: r.rooms.map((x) => x.room.number).sort() }));
  }

  /** Ghi khách chọn sống xanh cho một đêm: đặt phòng phải đang ở, đêm nằm trong kỳ lưu trú. Ghi trùng thì báo. */
  async addOptIn(propertyId: string, dto: EcoOptInDto, u: AuthUser) {
    const r = await this.prisma.reservation.findFirst({ where: { id: dto.reservationId, propertyId }, select: { id: true, code: true, status: true, checkIn: true, checkOut: true } });
    if (!r) throw new NotFoundException('Không có đặt phòng này ở cơ sở');
    if (r.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ ghi cho khách đang ở');
    const bd = fromDbDate((await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } })).businessDate);
    const night = (dto.night ?? bd) as IsoDate;
    if (night < fromDbDate(r.checkIn) || night >= fromDbDate(r.checkOut)) throw new BadRequestException('Đêm này không nằm trong kỳ lưu trú');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const e = await tx.ecoOptIn.create({ data: { propertyId, reservationId: r.id, night: toDbDate(night), kind: dto.kind, createdBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'eco.opt_in', entity: 'reservation', entityId: r.id, after: { code: r.code, night, kind: dto.kind } });
        return e;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Đã ghi lựa chọn này cho đêm này');
      throw e;
    }
  }
}
