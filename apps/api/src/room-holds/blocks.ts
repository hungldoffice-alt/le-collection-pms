import { Prisma } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';

type Db = { $queryRaw<T = unknown>(q: TemplateStringsArray | Prisma.Sql, ...v: unknown[]): Prisma.PrismaPromise<T> };

export interface BlockCell {
  eventId: string;
  roomTypeId: string;
  night: IsoDate;
  rooms: number;
  rate: string;
  picked: number;
  /** hết hạn giữ (qua block_cutoff) hoặc sự kiện không còn giữ chỗ */
  released: boolean;
  past: boolean;
  /** phòng còn giữ cho đoàn: chưa đặt và chưa nhả */
  outstanding: number;
}

/**
 * Khối phòng sự kiện trong khoảng đêm [from, to). Đã đặt = đêm phòng của các đặt phòng gắn sự kiện (đọc từ room_nights
 * nên huỷ hay trả sớm tự trừ). Chỉ sự kiện TENTATIVE/DEFINITE giữ phòng; qua block_cutoff thì phần chưa đặt tự nhả.
 */
export async function blockCells(db: Db, propertyId: string, from: IsoDate, to: IsoDate, eventId?: string): Promise<BlockCell[]> {
  const rows = await db.$queryRaw<{ event_id: string; room_type_id: string; night: Date; rooms: number; rate: bigint; released: boolean; past: boolean; picked: number }[]>`
    SELECT b.event_id, b.room_type_id, b.night, b.rooms, b.rate,
           (e.status NOT IN ('TENTATIVE', 'DEFINITE') OR (e.block_cutoff IS NOT NULL AND p.business_date > e.block_cutoff)) AS released,
           (b.night < p.business_date) AS past,
           (SELECT count(*) FROM room_nights rn
              JOIN reservation_rooms rr ON rr.id = rn.reservation_room_id
              JOIN reservations r ON r.id = rr.reservation_id
              JOIN rooms ro ON ro.id = rn.room_id
             WHERE r.event_id = b.event_id AND ro.room_type_id = b.room_type_id AND rn.night = b.night AND rn.kind = 'OCCUPIED')::int AS picked
      FROM event_room_blocks b
      JOIN events e ON e.id = b.event_id
      JOIN properties p ON p.id = e.property_id
     WHERE e.property_id = ${propertyId}
       AND b.night >= ${toDbDate(from)}::date AND b.night < ${toDbDate(to)}::date
       ${eventId ? Prisma.sql`AND b.event_id = ${eventId}::uuid` : Prisma.empty}
     ORDER BY b.night, b.room_type_id`;
  return rows.map((r) => ({
    eventId: r.event_id,
    roomTypeId: r.room_type_id,
    night: fromDbDate(r.night),
    rooms: r.rooms,
    rate: String(r.rate),
    picked: r.picked,
    released: r.released,
    past: r.past,
    outstanding: r.released || r.past ? 0 : Math.max(0, r.rooms - r.picked),
  }));
}
