import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ReservationStatus, RoomKind, RoomNightKind } from '@lc/db';
import { IsoDate, fromDbDate, nightsBetween, toDbDate } from '@lc/shared';
import { PrismaService, Tx, isUniqueViolation } from '../prisma/prisma.service';
import { assertConstructionClear } from '../capex/room-guard';
import { assertRampTx } from './ramp-up';

export type NightState = 'FREE' | 'OCCUPIED' | 'VIRTUAL_BLOCK' | 'OUT_OF_ORDER' | 'LINKED_UNAVAILABLE';

interface RoomLinks {
  id: string;
  kind: RoomKind;
  propertyId: string;
  parents: string[];
  children: string[];
}

/**
 * Tồn phòng theo đêm, gồm luật Linked Room của LE_JARDIN:
 * - Bán nguyên căn (WHOLE_VILLA) ⇒ mọi phòng con nhận VIRTUAL_BLOCK các đêm đó.
 * - Phòng con có bất kỳ chiếm dụng nào ⇒ nguyên căn không bán được các đêm đó.
 * Hàng rào chống overbooking: khoá dòng phòng (FOR UPDATE) trong transaction SERIALIZABLE,
 * và ràng buộc UNIQUE(room_id, night) ở bảng room_nights.
 */
@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  private async links(tx: Tx | PrismaService, roomIds: string[]): Promise<Map<string, RoomLinks>> {
    const rooms = await tx.room.findMany({
      where: { id: { in: roomIds } },
      select: { id: true, kind: true, propertyId: true, isActive: true, parents: { select: { parentRoomId: true } }, children: { select: { childRoomId: true } } },
    });
    const m = new Map<string, RoomLinks>();
    for (const r of rooms) {
      if (!r.isActive) continue;
      m.set(r.id, { id: r.id, kind: r.kind, propertyId: r.propertyId, parents: r.parents.map((p) => p.parentRoomId), children: r.children.map((c) => c.childRoomId) });
    }
    return m;
  }

  /**
   * Khoá dòng các phòng và mọi phòng liên kết (cha, con) theo thứ tự id. Gọi ĐẦU transaction, trước mọi lệnh
   * ghi tham chiếu tới rooms: khoá khoá ngoại (FOR KEY SHARE) lấy trước rồi mới nâng lên FOR UPDATE sẽ gây deadlock.
   */
  async lockRooms(tx: Tx, roomIds: string[]) {
    const m = await this.links(tx, roomIds);
    const ids = [...new Set([...m.values()].flatMap((l) => [l.id, ...l.parents, ...l.children]))].sort();
    if (ids.length) await tx.$queryRaw`SELECT id FROM rooms WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
    return m;
  }

  /**
   * Giữ phòng cho một dòng đặt phòng. Phải gọi bên trong PrismaService.serializable().
   * Ném ConflictException (409) nếu phòng hoặc phòng liên kết đã có chiếm dụng.
   */
  async hold(tx: Tx, args: { propertyId: string; roomId: string; reservationRoomId: string; checkIn: IsoDate; checkOut: IsoDate }) {
    const nights = nightsBetween(args.checkIn, args.checkOut);
    const l = (await this.links(tx, [args.roomId])).get(args.roomId);
    if (!l || l.propertyId !== args.propertyId) throw new NotFoundException('Không tìm thấy phòng trong cơ sở này');

    // Khoá (không đổi nếu lockRooms đã khoá trước trong cùng transaction).
    const lockIds = [...new Set([l.id, ...l.parents, ...l.children])].sort();
    await tx.$queryRaw`SELECT id FROM rooms WHERE id = ANY(${lockIds}::uuid[]) ORDER BY id FOR UPDATE`;

    const dates = nights.map(toDbDate);
    const conflict = await tx.roomNight.findFirst({
      where: { roomId: { in: lockIds }, night: { in: dates } },
      select: { roomId: true, night: true, kind: true },
      orderBy: { night: 'asc' },
    });
    if (conflict) {
      const who = conflict.roomId === l.id ? 'Phòng' : l.parents.includes(conflict.roomId) ? 'Nguyên căn chứa phòng này' : 'Một phòng trong căn';
      throw new ConflictException(`${who} đã có chiếm dụng đêm ${fromDbDate(conflict.night)} (${conflict.kind})`);
    }
    // Phase 85: phòng thi công / sát công trình
    await assertConstructionClear(tx, { roomIds: lockIds, reservationRoomId: args.reservationRoomId, checkIn: args.checkIn, checkOut: args.checkOut });

    const rows: { propertyId: string; roomId: string; night: Date; kind: RoomNightKind; reservationRoomId: string }[] = dates.map((night) => ({ propertyId: args.propertyId, roomId: l.id, night, kind: RoomNightKind.OCCUPIED, reservationRoomId: args.reservationRoomId }));
    if (l.kind === RoomKind.WHOLE_VILLA) {
      for (const child of l.children)
        for (const night of dates) rows.push({ propertyId: args.propertyId, roomId: child, night, kind: RoomNightKind.VIRTUAL_BLOCK, reservationRoomId: args.reservationRoomId });
    }
    try {
      await tx.roomNight.createMany({ data: rows });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Phòng vừa được giữ bởi giao dịch khác');
      throw e;
    }
    // Phase 164: mở bán dần (khách đang ở đổi phòng không bị chặn)
    await assertRampTx(tx, args.propertyId, nights, args.reservationRoomId);
    return { nights: nights.length, blockedChildren: l.kind === RoomKind.WHOLE_VILLA ? l.children.length : 0 };
  }

  /** Nhả mọi đêm (kể cả VIRTUAL_BLOCK) của các dòng đặt phòng. */
  async release(tx: Tx, reservationRoomIds: string[]) {
    const r = await tx.roomNight.deleteMany({ where: { reservationRoomId: { in: reservationRoomIds } } });
    return r.count;
  }

  /** Lưới tồn phòng (Tape Chart) cho một cơ sở trong khoảng ngày. */
  async grid(propertyId: string, from: IsoDate, to: IsoDate) {
    const nights = nightsBetween(from, to);
    const rooms = await this.prisma.room.findMany({
      where: { propertyId, isActive: true },
      orderBy: { number: 'asc' },
      select: { id: true, number: true, kind: true, hkStatus: true, roomType: { select: { id: true, code: true, name: true, isSellable: true } }, children: { select: { childRoomId: true } } },
    });
    const occ = await this.prisma.roomNight.findMany({
      where: { propertyId, night: { gte: toDbDate(from), lt: toDbDate(to) } },
      select: { roomId: true, night: true, kind: true, reservationRoom: { select: { id: true, ratePerNight: true, reservation: { select: { id: true, code: true, status: true, channel: true, checkIn: true, checkOut: true, adults: true, children: true, guest: { select: { fullName: true } }, agent: { select: { name: true } } } } } } },
    });
    const at = new Map<string, (typeof occ)[number]>();
    for (const o of occ) at.set(o.roomId + '|' + fromDbDate(o.night), o);
    const out = rooms.map((r) => ({
      id: r.id,
      number: r.number,
      kind: r.kind,
      hkStatus: r.hkStatus,
      roomType: r.roomType,
      nights: nights.map((d) => {
        const o = at.get(r.id + '|' + d);
        if (o) {
          const res = o.reservationRoom?.reservation;
          return {
            date: d,
            state: o.kind as NightState,
            reservation: res
              ? { id: res.id, code: res.code, guest: res.guest.fullName, status: res.status, source: res.agent?.name ?? res.channel, checkIn: fromDbDate(res.checkIn), checkOut: fromDbDate(res.checkOut), pax: res.adults + res.children, ratePerNight: o.reservationRoom!.ratePerNight.toString(), reservationRoomId: o.reservationRoom!.id }
              : null,
          };
        }
        if (r.kind === RoomKind.WHOLE_VILLA && r.children.some((c) => at.has(c.childRoomId + '|' + d))) return { date: d, state: 'LINKED_UNAVAILABLE' as NightState, reservation: null };
        return { date: d, state: 'FREE' as NightState, reservation: null };
      }),
    }));
    // Bán vượt chưa xếp phòng theo hạng × đêm (tape chart hiện "+N vượt")
    const ob = await this.prisma.reservation.findMany({
      where: { propertyId, overbooked: true, status: ReservationStatus.CONFIRMED, checkIn: { lt: toDbDate(to) }, checkOut: { gt: toDbDate(from) } },
      select: { id: true, code: true, waitlistRoomTypeId: true, waitlistRooms: true, checkIn: true, checkOut: true, guest: { select: { fullName: true } } },
    });
    const overbooked: Record<string, Record<IsoDate, number>> = {};
    for (const r of ob) {
      const k = r.waitlistRoomTypeId ?? '?';
      for (const d of nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut))) if (d >= from && d < to) {
        overbooked[k] ??= {};
        overbooked[k][d] = (overbooked[k][d] ?? 0) + (r.waitlistRooms ?? 1);
      }
    }
    return { propertyId, from, to, rooms: out, overbooked, overbookings: ob.map((r) => ({ id: r.id, code: r.code, roomTypeId: r.waitlistRoomTypeId, rooms: r.waitlistRooms ?? 1, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), guest: r.guest.fullName })) };
  }

  /** Số phòng trống theo hạng phòng và đêm (đẩy lên OTA). Nguyên căn và phòng con loại trừ nhau. Không gồm loại phòng Nội bộ. */
  async inventory(propertyId: string, from: IsoDate, to: IsoDate) {
    const g = await this.grid(propertyId, from, to);
    const by: Record<string, { roomTypeId: string; code: string; name: string; available: Record<IsoDate, number> }> = {};
    for (const r of g.rooms) {
      if (!r.roomType.isSellable) continue; // loại phòng Nội bộ: không mở bán
      const k = r.roomType.id;
      by[k] ??= { roomTypeId: k, code: r.roomType.code, name: r.roomType.name, available: Object.fromEntries(r.nights.map((n) => [n.date, 0])) };
      for (const n of r.nights) if (n.state === 'FREE') by[k].available[n.date] += 1;
    }
    return Object.values(by);
  }
}
