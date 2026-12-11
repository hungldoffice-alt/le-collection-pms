import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';
import type { PrismaService } from '../prisma/prisma.service';

export type RestrictionCode = 'CLOSED' | 'CTA' | 'CTD' | 'MIN_STAY' | 'MAX_STAY';
export interface RestrictionWarning {
  code: RestrictionCode;
  date: IsoDate;
  message: string;
}

const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/**
 * Kiểm tra một kỳ lưu trú với giới hạn bán của hạng phòng: ngừng bán đêm nào, không nhận khách ngày đến,
 * không trả phòng ngày đi, số đêm tối thiểu/tối đa theo ngày đến (như Opera/channel manager).
 */
export async function checkRestrictions(db: Tx | PrismaService, roomTypeId: string, checkIn: IsoDate, checkOut: IsoDate): Promise<RestrictionWarning[]> {
  if (checkOut <= checkIn) return [];
  const rows = await db.sellRestriction.findMany({ where: { roomTypeId, date: { gte: toDbDate(checkIn), lte: toDbDate(checkOut) } } });
  const by = new Map(rows.map((r) => [fromDbDate(r.date), r]));
  const out: RestrictionWarning[] = [];
  let nights = 0;
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) {
    nights++;
    if (by.get(d)?.closed) out.push({ code: 'CLOSED', date: d, message: `Ngừng bán đêm ${dmy(d)}` });
  }
  const arr = by.get(checkIn);
  if (arr?.cta) out.push({ code: 'CTA', date: checkIn, message: `Không nhận khách đến ngày ${dmy(checkIn)}` });
  if (by.get(checkOut)?.ctd) out.push({ code: 'CTD', date: checkOut, message: `Không nhận trả phòng ngày ${dmy(checkOut)}` });
  if (arr?.minStay && nights < arr.minStay) out.push({ code: 'MIN_STAY', date: checkIn, message: `Đến ngày ${dmy(checkIn)} phải ở tối thiểu ${arr.minStay} đêm (đang ${nights})` });
  if (arr?.maxStay && nights > arr.maxStay) out.push({ code: 'MAX_STAY', date: checkIn, message: `Đến ngày ${dmy(checkIn)} chỉ được ở tối đa ${arr.maxStay} đêm (đang ${nights})` });
  return out;
}
