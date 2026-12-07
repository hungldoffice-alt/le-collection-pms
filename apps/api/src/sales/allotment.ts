import { Prisma } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';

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
}

/**
 * Tình trạng allotment của cơ sở trong khoảng đêm [from, to). Đã bán = số đêm phòng của các đặt phòng thuộc hợp đồng
 * (đọc từ room_nights nên huỷ hay trả sớm tự trừ). Allotment SOFT: phần chưa bán tự nhả khi ngày kinh doanh + cut-off > đêm đó.
 * Allotment HARD (mua đứt): không tự nhả; phần không dùng tính tiền cho đối tác.
 */
export async function allotmentCells(db: Db, propertyId: string, from: IsoDate, to: IsoDate, contractId?: string): Promise<AllotmentCell[]> {
  const rows = await db.$queryRaw<{ contract_id: string; room_type_id: string; night: Date; rooms: number; released: boolean; hard: boolean; past: boolean; picked: number }[]>`
    SELECT a.contract_id, a.room_type_id, a.night, a.rooms,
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
  }));
}

/** Số phòng đang giữ cho đối tác theo hạng phòng và đêm; kênh bán công khai phải chừa lại. Bỏ qua một hợp đồng khi chính nó đặt. */
export async function protectedRooms(db: Db, propertyId: string, from: IsoDate, to: IsoDate, exceptContractId?: string) {
  const out = new Map<string, number>(); // `${roomTypeId}|${night}`
  for (const c of await allotmentCells(db, propertyId, from, to)) {
    if (c.contractId === exceptContractId || c.outstanding === 0) continue;
    const k = `${c.roomTypeId}|${c.night}`;
    out.set(k, (out.get(k) ?? 0) + c.outstanding);
  }
  return out;
}
