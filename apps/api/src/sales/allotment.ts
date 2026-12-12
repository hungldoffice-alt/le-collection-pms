import { Prisma } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { blockCells } from '../mice/blocks';

type Db = { $queryRaw<T = unknown>(q: TemplateStringsArray | Prisma.Sql, ...v: unknown[]): Prisma.PrismaPromise<T> };

export interface AllotmentCell {
  contractId: string;
  roomTypeId: string;
  night: IsoDate;
  rooms: number;
  picked: number;
  released: boolean;
  hard: boolean;
  /** đêm đã qua (trước ngày kinh doanh) */
  past: boolean;
  /** phòng còn giữ cho đối tác: chưa bán và chưa tới hạn nhả */
  outstanding: number;
  /** Phase 74: job hằng ngày đã ghi nhận nhả lúc nào, bao nhiêu phòng */
  releasedAt: Date | null;
  releasedRooms: number | null;
}

/**
 * Tình trạng allotment của cơ sở trong khoảng đêm [from, to). Đã bán = số đêm phòng của các đặt phòng thuộc hợp đồng
 * (đọc từ room_nights nên huỷ hay trả sớm tự trừ). Allotment SOFT: phần chưa bán tự nhả khi ngày kinh doanh + cut-off > đêm đó.
 * Allotment HARD (mua đứt): không tự nhả; phần không dùng tính tiền cho đối tác.
 */
export async function allotmentCells(db: Db, propertyId: string, from: IsoDate, to: IsoDate, contractId?: string): Promise<AllotmentCell[]> {
  const rows = await db.$queryRaw<{ contract_id: string; room_type_id: string; night: Date; rooms: number; released: boolean; hard: boolean; past: boolean; picked: number; released_at: Date | null; released_rooms: number | null }[]>`
    SELECT a.contract_id, a.room_type_id, a.night, a.rooms, a.released_at, a.released_rooms,
           (c.allotment_kind = 'SOFT' AND p.business_date + c.cutoff_days > a.night) AS released,
           (c.allotment_kind = 'HARD') AS hard,
           (a.night < p.business_date) AS past,
           (SELECT count(*) FROM room_nights rn
              JOIN reservation_rooms rr ON rr.id = rn.reservation_room_id
              JOIN reservations r ON r.id = rr.reservation_id
              JOIN rooms ro ON ro.id = rn.room_id
             WHERE r.contract_id = a.contract_id AND ro.room_type_id = a.room_type_id AND rn.night = a.night AND rn.kind = 'OCCUPIED')::int AS picked
      FROM allotments a
      JOIN sales_contracts c ON c.id = a.contract_id
      JOIN properties p ON p.id = c.property_id
     WHERE c.property_id = ${propertyId} AND c.is_active
       AND a.night >= ${toDbDate(from)}::date AND a.night < ${toDbDate(to)}::date
       ${contractId ? Prisma.sql`AND a.contract_id = ${contractId}::uuid` : Prisma.empty}
     ORDER BY a.night, a.room_type_id`;
  return rows.map((r) => ({
    contractId: r.contract_id,
    roomTypeId: r.room_type_id,
    night: fromDbDate(r.night),
    rooms: r.rooms,
    picked: r.picked,
    released: r.released,
    hard: r.hard,
    past: r.past,
    outstanding: r.released || r.past ? 0 : Math.max(0, r.rooms - r.picked),
    releasedAt: r.released_at,
    releasedRooms: r.released_rooms,
  }));
}

/**
 * Số phòng đang giữ theo hạng phòng và đêm: allotment của đối tác và khối phòng của sự kiện MICE.
 * Kênh bán công khai phải chừa lại. Bỏ qua chính hợp đồng / sự kiện đang đặt.
 */
export async function protectedRooms(db: Db, propertyId: string, from: IsoDate, to: IsoDate, except: string | { contractId?: string; eventId?: string } = {}) {
  const ex = typeof except === 'string' ? { contractId: except } : except;
  const out = new Map<string, number>(); // `${roomTypeId}|${night}`
  const add = (roomTypeId: string, night: string, n: number) => {
    if (n === 0) return;
    const k = `${roomTypeId}|${night}`;
    out.set(k, (out.get(k) ?? 0) + n);
  };
  for (const c of await allotmentCells(db, propertyId, from, to)) if (c.contractId !== ex.contractId) add(c.roomTypeId, c.night, c.outstanding);
  for (const b of await blockCells(db, propertyId, from, to)) if (b.eventId !== ex.eventId) add(b.roomTypeId, b.night, b.outstanding);
  return out;
}
