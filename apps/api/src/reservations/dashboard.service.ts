import { Injectable, NotFoundException } from '@nestjs/common';
import { ReservationStatus, RoomNightKind } from '@lc/db';
import { IsoDate, fromDbDate, nightsBetween, toDbDate } from '@lc/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SELLABLE_ROOM } from '../common/sellable';

const addDays = (d: IsoDate, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const LIVE: ReservationStatus[] = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT, ReservationStatus.TENTATIVE];

/**
 * Số liệu tổng quan một cơ sở, tính từ đêm chiếm phòng (room_nights) và giá/đêm của từng phòng đã đặt.
 * Giá/đêm đã gồm phí phục vụ và VAT (giá gộp), nên ADR, RevPAR, doanh thu ở đây là số gộp, chưa phải doanh thu thuần.
 * Phòng khả dụng = phòng đang bán (không gồm loại Nội bộ), trừ nguyên căn villa (tránh đếm hai lần với phòng con), trừ phòng hỏng trong đêm.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async property(propertyId: string, days = 30) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, name: true, businessDate: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    days = Math.min(Math.max(Math.trunc(days) || 30, 7), 90);
    const from = fromDbDate(prop.businessDate);
    const to = addDays(from, days);
    const dates = nightsBetween(from, to);

    const rooms = await this.prisma.room.findMany({
      where: { propertyId, ...SELLABLE_ROOM },
      select: { id: true, roomType: { select: { code: true, name: true } } },
    });
    const roomIds = rooms.map((r) => r.id);
    const nights = await this.prisma.roomNight.findMany({
      where: { propertyId, roomId: { in: roomIds }, night: { gte: toDbDate(from), lt: toDbDate(to) } },
      select: {
        roomId: true, night: true, kind: true,
        reservationRoom: { select: { ratePerNight: true, reservation: { select: { status: true, houseUse: true, channel: true, agent: { select: { name: true } } } } } },
      },
    });

    type Day = { date: IsoDate; occupied: number; outOfOrder: number; revenue: bigint };
    const byDate = new Map<IsoDate, Day>(dates.map((d) => [d, { date: d, occupied: 0, outOfOrder: 0, revenue: 0n }]));
    const typeOf = new Map(rooms.map((r) => [r.id, r.roomType]));
    const types = new Map<string, { code: string; name: string; rooms: number; occupied: number; revenue: bigint }>();
    for (const r of rooms) {
      const t = types.get(r.roomType.code) ?? { ...r.roomType, rooms: 0, occupied: 0, revenue: 0n };
      t.rooms++;
      types.set(r.roomType.code, t);
    }
    const sources = new Map<string, { source: string; roomNights: number; revenue: bigint }>();
    for (const n of nights) {
      const day = byDate.get(fromDbDate(n.night));
      if (!day) continue;
      if (n.kind === RoomNightKind.OUT_OF_ORDER) { day.outOfOrder++; continue; }
      const res = n.reservationRoom?.reservation;
      if (n.kind !== RoomNightKind.OCCUPIED || !res || res.houseUse || !LIVE.includes(res.status)) continue;
      const rate = n.reservationRoom!.ratePerNight;
      day.occupied++;
      day.revenue += rate;
      const t = types.get(typeOf.get(n.roomId)!.code)!;
      t.occupied++;
      t.revenue += rate;
      const name = res.agent?.name ?? res.channel ?? 'Khác';
      const s = sources.get(name) ?? { source: name, roomNights: 0, revenue: 0n };
      s.roomNights++;
      s.revenue += rate;
      sources.set(name, s);
    }

    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
    const forecast = [...byDate.values()].map((d) => {
      const available = rooms.length - d.outOfOrder;
      return { date: d.date, available, occupied: d.occupied, occupancy: pct(d.occupied, available), revenue: d.revenue.toString(), adr: d.occupied ? (d.revenue / BigInt(d.occupied)).toString() : '0' };
    });
    const sum = forecast.reduce((a, d) => ({ available: a.available + d.available, occupied: a.occupied + d.occupied, revenue: a.revenue + BigInt(d.revenue) }), { available: 0, occupied: 0, revenue: 0n });
    const tonight = forecast[0];

    // Khách đến, khách đi, đang ở trong ngày kinh doanh (đặt phòng còn hiệu lực)
    const day = toDbDate(from);
    const moving = await this.prisma.reservation.findMany({
      where: { propertyId, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] }, OR: [{ checkIn: day }, { checkOut: day }, { checkIn: { lt: day }, checkOut: { gt: day } }] },
      select: { status: true, checkIn: true, checkOut: true, adults: true, children: true },
    });
    const isDay = (d: Date) => fromDbDate(d) === from;
    const arrivals = moving.filter((r) => isDay(r.checkIn));
    const departures = moving.filter((r) => isDay(r.checkOut));
    const staying = moving.filter((r) => !isDay(r.checkOut));

    // Hoạt động trong ngày (học từ thẻ tổng quan của ASTA): đặt mới, huỷ, không đến, danh sách chờ, ngày kín phòng.
    // "Hôm nay" = ngày kinh doanh theo giờ Việt Nam (00:00 đến 24:00 +07).
    const dayStart = new Date(Date.parse(`${from}T00:00:00+07:00`));
    const dayEnd = new Date(dayStart.getTime() + 864e5);
    const [created, cancelled, waitlist] = await Promise.all([
      this.prisma.reservation.findMany({
        where: { propertyId, createdAt: { gte: dayStart, lt: dayEnd }, status: { not: ReservationStatus.WAITLIST } },
        select: { channel: true, checkIn: true, checkOut: true, rooms: { select: { ratePerNight: true } } },
      }),
      this.prisma.reservation.findMany({
        where: { propertyId, status: { in: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] }, OR: [{ cancelledAt: { gte: dayStart, lt: dayEnd } }, { status: ReservationStatus.NO_SHOW, checkIn: { gte: toDbDate(addDays(from, -1)), lte: day } }] },
        select: { status: true, checkIn: true, checkOut: true, rooms: { select: { ratePerNight: true } } },
      }),
      this.prisma.reservation.count({ where: { propertyId, status: ReservationStatus.WAITLIST, checkOut: { gt: day } } }),
    ]);
    const value = (r: { checkIn: Date; checkOut: Date; rooms: { ratePerNight: bigint }[] }) =>
      r.rooms.reduce((a, x) => a + x.ratePerNight, 0n) * BigInt(Math.max(0, Math.round((r.checkOut.getTime() - r.checkIn.getTime()) / 864e5)));
    const full = forecast.filter((d) => d.available > 0 && d.occupied >= d.available);
    const activity = {
      newBookings: created.length,
      newRoomNights: created.reduce((a, r) => a + r.rooms.length * Math.round((r.checkOut.getTime() - r.checkIn.getTime()) / 864e5), 0),
      newValue: created.reduce((a, r) => a + value(r), 0n).toString(),
      cancellations: cancelled.filter((r) => r.status === ReservationStatus.CANCELLED).length,
      noShows: cancelled.filter((r) => r.status === ReservationStatus.NO_SHOW).length,
      lostValue: cancelled.reduce((a, r) => a + value(r), 0n).toString(),
      waitlist,
      fullDays: full.length,
      firstFullDay: full[0]?.date ?? null,
    };

    return {
      propertyId, name: prop.name, businessDate: from, days, rooms: rooms.length, activity,
      today: {
        occupied: tonight.occupied, available: tonight.available, occupancy: tonight.occupancy,
        adr: tonight.adr, revpar: tonight.available ? (BigInt(tonight.revenue) / BigInt(tonight.available)).toString() : '0', revenue: tonight.revenue,
        arrivals: arrivals.length, arrivalsDone: arrivals.filter((r) => r.status !== ReservationStatus.CONFIRMED).length,
        departures: departures.length, departuresDone: departures.filter((r) => r.status === ReservationStatus.CHECKED_OUT).length,
        guests: staying.reduce((a, r) => a + r.adults + r.children, 0),
      },
      period: {
        from, to, occupancy: pct(sum.occupied, sum.available), roomNights: sum.occupied, revenue: sum.revenue.toString(),
        adr: sum.occupied ? (sum.revenue / BigInt(sum.occupied)).toString() : '0', revpar: sum.available ? (sum.revenue / BigInt(sum.available)).toString() : '0',
      },
      forecast,
      roomTypes: [...types.values()].map((t) => ({ code: t.code, name: t.name, rooms: t.rooms, occupancy: pct(t.occupied, t.rooms * dates.length), roomNights: t.occupied, revenue: t.revenue.toString() })).sort((a, b) => b.roomNights - a.roomNights),
      sources: [...sources.values()].map((s) => ({ ...s, share: pct(s.roomNights, sum.occupied), revenue: s.revenue.toString() })).sort((a, b) => b.roomNights - a.roomNights),
    };
  }
}
