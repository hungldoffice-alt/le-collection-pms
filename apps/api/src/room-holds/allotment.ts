import { Prisma } from '@lc/db';
import { fmtDate, fromDbDate, nightsBetween, toDbDate, type IsoDate } from '@lc/shared';
import { blockCells } from './blocks';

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
 * Allotment COMMIT (cam kết sản lượng): nhả theo cut-off như SOFT, thiếu cam kết thì đối tác trả tiền lúc chốt kỳ.
 * Allotment HARD (mua đứt): không tự nhả; phần không dùng tính tiền cho đối tác.
 * Xem một hợp đồng thì đọc được cả hợp đồng đã hết hạn / đã ngừng (để chốt kỳ cuối), nhưng không còn giữ phòng. Đêm từ ngày
 * ngừng (ended_on) hoặc sau hạn hợp đồng không tính.
 */
export async function allotmentCells(db: Db, propertyId: string, from: IsoDate, to: IsoDate, contractId?: string): Promise<AllotmentCell[]> {
  const rows = await db.$queryRaw<{ contract_id: string; room_type_id: string; night: Date; rooms: number; released: boolean; hard: boolean; past: boolean; picked: number; released_at: Date | null; released_rooms: number | null }[]>`
    SELECT a.contract_id, a.room_type_id, a.night, a.rooms, a.released_at, a.released_rooms,
           (NOT c.is_active OR (c.allotment_kind <> 'HARD' AND p.business_date + c.cutoff_days > a.night)) AS released,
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
     WHERE c.property_id = ${propertyId} AND a.night <= c.valid_to AND (c.ended_on IS NULL OR a.night < c.ended_on)
       AND a.night >= ${toDbDate(from)}::date AND a.night < ${toDbDate(to)}::date
       ${contractId ? Prisma.sql`AND a.contract_id = ${contractId}::uuid` : Prisma.sql`AND c.is_active`}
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

/** Phòng trống thật theo hạng và đêm (nguyên căn chỉ trống khi mọi phòng con trống), đọc ngay trong giao dịch đang ghi */
export async function freeRooms(db: Db, propertyId: string, roomTypeIds: string[], from: IsoDate, to: IsoDate) {
  const rows = await db.$queryRaw<{ room_type_id: string; night: Date; free: number }[]>`
    SELECT r.room_type_id, d.night::date AS night, count(*) FILTER (WHERE NOT EXISTS (
             SELECT 1 FROM room_nights rn
              WHERE rn.night = d.night::date AND (rn.room_id = r.id OR rn.room_id IN (SELECT x.child_room_id FROM room_relationships x WHERE x.parent_room_id = r.id))))::int AS free
      FROM rooms r
      CROSS JOIN generate_series(${toDbDate(from)}::date, ${toDbDate(to)}::date - 1, interval '1 day') AS d(night)
     WHERE r.property_id = ${propertyId} AND r.is_active AND r.room_type_id = ANY(${roomTypeIds}::uuid[])
     GROUP BY 1, 2`;
  return new Map(rows.map((r) => [`${r.room_type_id}|${fromDbDate(r.night)}`, r.free]));
}

/**
 * Bán thẳng (lễ tân, khách vãng lai, giữ phòng chờ cọc) có lấn vào phòng đang giữ cho đối tác hoặc đoàn không.
 * Trả một cảnh báo cho mỗi đêm bị lấn; hạng đã hết phòng thật thì để bước giữ phòng báo hết. Đêm chưa có ai giữ thì không đọc thêm.
 */
export async function heldRoomWarnings(db: Db, propertyId: string, need: ReadonlyMap<string, number>, from: IsoDate, to: IsoDate) {
  const held = await protectedRooms(db, propertyId, from, to);
  const types = [...need.keys()].filter((t) => [...held].some(([k, n]) => n > 0 && k.startsWith(`${t}|`)));
  if (!types.length) return [];
  const free = await freeRooms(db, propertyId, types, from, to);
  const out: { roomTypeId: string; code: 'HELD'; date: IsoDate; message: string }[] = [];
  for (const t of types)
    for (const n of nightsBetween(from, to)) {
      const h = held.get(`${t}|${n}`) ?? 0;
      const f = free.get(`${t}|${n}`) ?? 0;
      if (h > 0 && f > 0 && f - h < need.get(t)!) out.push({ roomTypeId: t, code: 'HELD', date: n, message: `Đêm ${fmtDate(n)} còn ${f} phòng trống nhưng đang giữ ${h} phòng cho đối tác hoặc đoàn` });
    }
  return out;
}
