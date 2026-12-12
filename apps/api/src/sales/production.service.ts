import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BookingSourceKind, ReservationStatus } from '@lc/db';
import { IsoDate, addDays, fromDbDate, nightsBetween, toDbDate, hasRooms } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

export type ProductionBy = 'source' | 'segment' | 'agent' | 'roomType';

/** Danh mục nguồn đặt, phân khúc thị trường và báo cáo sản lượng (đêm phòng, doanh thu phòng, ADR). */
@Injectable()
export class ProductionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async catalog(propertyId: string) {
    const [sources, segments, agents] = await Promise.all([
      this.prisma.bookingSource.findMany({ where: { propertyId }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.prisma.marketSegment.findMany({ where: { propertyId }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.prisma.salesAgent.findMany({ where: { isActive: true, contracts: { some: { propertyId } } }, select: { id: true, code: true, name: true, kind: true }, orderBy: { name: 'asc' } }).catch(() => []),
    ]);
    return { propertyId, sources, segments, agents };
  }

  async upsertSource(propertyId: string, dto: { name: string; kind?: BookingSourceKind; defaultSegment?: string | null; isActive?: boolean; sortOrder?: number }, actor?: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { kind: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    if (!hasRooms(prop.kind)) throw new BadRequestException('Cơ sở này không có phòng lưu trú');
    const name = dto.name.trim();
    if (dto.defaultSegment) await this.requireSegment(propertyId, dto.defaultSegment);
    const row = await this.prisma.bookingSource.upsert({
      where: { propertyId_name: { propertyId, name } },
      update: { kind: dto.kind, defaultSegment: dto.defaultSegment, isActive: dto.isActive, sortOrder: dto.sortOrder },
      create: { propertyId, name, kind: dto.kind ?? BookingSourceKind.OTHER, defaultSegment: dto.defaultSegment ?? null, isActive: dto.isActive ?? true, sortOrder: dto.sortOrder ?? 100 },
    });
    await this.audit.log(this.prisma, { actor, propertyId, action: 'sales.source_upsert', entity: 'booking_source', entityId: row.id, after: { name, kind: row.kind, defaultSegment: row.defaultSegment, isActive: row.isActive } });
    return row;
  }

  async upsertSegment(propertyId: string, dto: { name: string; isActive?: boolean; sortOrder?: number }, actor?: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { kind: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const name = dto.name.trim();
    const row = await this.prisma.marketSegment.upsert({
      where: { propertyId_name: { propertyId, name } },
      update: { isActive: dto.isActive, sortOrder: dto.sortOrder },
      create: { propertyId, name, isActive: dto.isActive ?? true, sortOrder: dto.sortOrder ?? 100 },
    });
    await this.audit.log(this.prisma, { actor, propertyId, action: 'sales.segment_upsert', entity: 'market_segment', entityId: row.id, after: { name, isActive: row.isActive } });
    return row;
  }

  private async requireSegment(propertyId: string, name: string) {
    const s = await this.prisma.marketSegment.findUnique({ where: { propertyId_name: { propertyId, name } } });
    if (!s) throw new ConflictException(`Chưa có phân khúc "${name}" ở cơ sở này`);
  }

  /**
   * Sản lượng theo đêm lưu trú trong khoảng [from, to): mỗi đêm phòng tính giá đêm (đã gồm phí phục vụ và VAT).
   * Đặt phòng huỷ / không đến đã nhả đêm nên không vào số liệu. Kèm pick-up: phần đặt trong 7 ngày gần nhất.
   */
  async production(propertyId: string, from: IsoDate, to: IsoDate, by: ProductionBy = 'source') {
    const nights = nightsBetween(from, to);
    if (nights.length > 400) throw new BadRequestException('Tối đa 400 ngày');
    if (!['source', 'segment', 'agent', 'roomType'].includes(by)) throw new BadRequestException('by phải là source, segment, agent hoặc roomType');
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const pickupFrom = toDbDate(addDays(fromDbDate(prop.businessDate), -7));
    const rows = await this.prisma.roomNight.findMany({
      where: { propertyId, kind: 'OCCUPIED', night: { gte: toDbDate(from), lt: toDbDate(to) }, room: { roomType: { isSellable: true } }, reservationRoom: { reservation: { status: { notIn: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] }, houseUse: false } } },
      select: {
        reservationRoom: {
          select: {
            ratePerNight: true,
            room: { select: { roomType: { select: { code: true, name: true } } } },
            reservation: { select: { id: true, channel: true, segment: true, createdAt: true, agent: { select: { name: true } } } },
          },
        },
      },
    });
    // phòng con của nguyên căn chỉ mang VIRTUAL_BLOCK nên không bị tính hai lần
    const groups = new Map<string, { key: string; bookings: Set<string>; roomNights: number; revenue: bigint; pickupNights: number; pickupRevenue: bigint }>();
    let totalNights = 0;
    let totalRevenue = 0n;
    for (const r of rows) {
      const rr = r.reservationRoom;
      if (!rr) continue;
      const res = rr.reservation;
      const key =
        by === 'segment' ? res.segment ?? '(chưa phân khúc)' : by === 'agent' ? res.agent?.name ?? '(không qua đại lý)' : by === 'roomType' ? `${rr.room.roomType.code} ${rr.room.roomType.name}` : res.channel;
      const g = groups.get(key) ?? { key, bookings: new Set<string>(), roomNights: 0, revenue: 0n, pickupNights: 0, pickupRevenue: 0n };
      g.bookings.add(res.id);
      g.roomNights += 1;
      g.revenue += rr.ratePerNight;
      if (res.createdAt >= pickupFrom) {
        g.pickupNights += 1;
        g.pickupRevenue += rr.ratePerNight;
      }
      groups.set(key, g);
      totalNights += 1;
      totalRevenue += rr.ratePerNight;
    }
    const out = [...groups.values()]
      .map((g) => ({
        key: g.key,
        bookings: g.bookings.size,
        roomNights: g.roomNights,
        revenue: g.revenue.toString(),
        adr: g.roomNights ? (g.revenue / BigInt(g.roomNights)).toString() : '0',
        share: totalRevenue > 0n ? Number((g.revenue * 10000n) / totalRevenue) / 100 : 0,
        pickupNights: g.pickupNights,
        pickupRevenue: g.pickupRevenue.toString(),
      }))
      .sort((a, b) => (BigInt(b.revenue) > BigInt(a.revenue) ? 1 : BigInt(b.revenue) < BigInt(a.revenue) ? -1 : b.roomNights - a.roomNights));
    return {
      propertyId, from, to, by, days: nights.length, pickupSince: fromDbDate(pickupFrom),
      total: { roomNights: totalNights, revenue: totalRevenue.toString(), adr: totalNights ? (totalRevenue / BigInt(totalNights)).toString() : '0', bookings: new Set(rows.map((r) => r.reservationRoom?.reservation.id)).size },
      rows: out,
    };
  }
}
