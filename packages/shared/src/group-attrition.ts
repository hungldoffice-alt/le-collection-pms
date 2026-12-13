import { addDays, type IsoDate } from './business-date';

/**
 * Phase 153: điều khoản hụt phòng (attrition) của đoàn / sự kiện.
 * Hợp đồng cam kết số đêm phòng tối thiểu và doanh thu ăn uống tối thiểu; đoàn được hụt tối đa allowable% mà không bị phạt.
 * Ở mỗi mốc soát (mặc định T-30, T-14, T-7 trước ngày đến, và ngày nhả khối phòng nếu có), hệ thống tính phần hụt so với mức
 * bảo đảm và ghi phí phạt vào folio tổng của sự kiện (chỉ ghi phần tăng thêm so với các mốc trước), rồi mới nhả phòng chưa đặt.
 */
export const ATTRITION_MILESTONES_DEFAULT = [30, 14, 7] as const;
export const ATTRITION_ALLOWABLE_BP_DEFAULT = 2000;

export interface AttritionTerms {
  contractedRoomNights: number;
  allowableBp: number;
  /** doanh thu ăn uống tối thiểu (đã gồm phí phục vụ, VAT), 0 = không cam kết */
  minCatering: bigint;
  cateringAllowableBp: number;
  /** giá phạt mỗi đêm phòng hụt (VND) */
  penaltyRate: bigint;
}

export interface AttritionInput {
  pickedRoomNights: number;
  cateringActual: bigint;
  /** đã ghi ở các mốc trước */
  roomCharged: bigint;
  cateringCharged: bigint;
}

export interface AttritionResult {
  guaranteedRoomNights: number;
  shortfallRoomNights: number;
  roomPenaltyTotal: bigint;
  roomDelta: bigint;
  cateringGuaranteed: bigint;
  cateringShortfall: bigint;
  cateringDelta: bigint;
}

/** Mức bảo đảm = cam kết × (1 − được hụt), làm tròn lên (đêm phòng) / lên đến đồng */
export function guaranteedNights(contracted: number, allowableBp: number): number {
  return Math.ceil((contracted * (10000 - allowableBp)) / 10000);
}
export function guaranteedAmount(amount: bigint, allowableBp: number): bigint {
  const n = amount * BigInt(10000 - allowableBp);
  return n / 10000n + (n % 10000n > 0n ? 1n : 0n);
}

export function attritionCalc(t: AttritionTerms, x: AttritionInput): AttritionResult {
  const guaranteedRoomNights = guaranteedNights(t.contractedRoomNights, t.allowableBp);
  const shortfallRoomNights = Math.max(0, guaranteedRoomNights - x.pickedRoomNights);
  const roomPenaltyTotal = BigInt(shortfallRoomNights) * t.penaltyRate;
  const roomDelta = roomPenaltyTotal > x.roomCharged ? roomPenaltyTotal - x.roomCharged : 0n;
  const cateringGuaranteed = t.minCatering > 0n ? guaranteedAmount(t.minCatering, t.cateringAllowableBp) : 0n;
  const cateringShortfall = cateringGuaranteed > x.cateringActual ? cateringGuaranteed - x.cateringActual : 0n;
  const cateringDelta = cateringShortfall > x.cateringCharged ? cateringShortfall - x.cateringCharged : 0n;
  return { guaranteedRoomNights, shortfallRoomNights, roomPenaltyTotal, roomDelta, cateringGuaranteed, cateringShortfall, cateringDelta };
}

/** Giá phạt mặc định: giá đoàn bình quân theo số phòng của khối phòng (làm tròn xuống đồng) */
export function weightedBlockRate(cells: readonly { rooms: number; rate: bigint }[]): bigint {
  const rooms = cells.reduce((a, c) => a + c.rooms, 0);
  if (!rooms) return 0n;
  return cells.reduce((a, c) => a + c.rate * BigInt(c.rooms), 0n) / BigInt(rooms);
}

export interface AttritionMilestone {
  /** T30, T14, T7… hoặc CUTOFF */
  code: string;
  date: IsoDate;
  label: string;
}

/** Lịch mốc soát: T-n trước ngày đến (bỏ mốc trùng ngày), thêm ngày nhả khối phòng nếu khác các mốc; sắp theo ngày */
export function attritionSchedule(startDate: IsoDate, days: readonly number[], blockCutoff?: IsoDate | null): AttritionMilestone[] {
  const out: AttritionMilestone[] = [];
  for (const d of [...new Set(days)].filter((n) => Number.isInteger(n) && n >= 1 && n <= 365).sort((a, b) => b - a)) {
    const date = addDays(startDate, -d);
    if (!out.some((m) => m.date === date)) out.push({ code: `T${d}`, date, label: `T-${d} (${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)})` });
  }
  if (blockCutoff && blockCutoff < startDate && !out.some((m) => m.date === blockCutoff)) {
    out.push({ code: 'CUTOFF', date: blockCutoff, label: `Hạn nhả khối phòng (${blockCutoff.slice(8, 10)}/${blockCutoff.slice(5, 7)}/${blockCutoff.slice(0, 4)})` });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Mốc đến hạn soát ở ngày kinh doanh này: ngày mốc ≤ ngày kinh doanh, chưa soát, sự kiện chưa bắt đầu (hoặc bắt đầu hôm nay) */
export function dueMilestones(schedule: readonly AttritionMilestone[], businessDate: IsoDate, done: readonly string[], startDate: IsoDate): AttritionMilestone[] {
  if (businessDate > startDate) return [];
  return schedule.filter((m) => m.date <= businessDate && !done.includes(m.code));
}

export function parseMilestoneDays(s: string | undefined | null): number[] {
  const v = (s ?? '').split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 365);
  return v.length ? [...new Set(v)].sort((a, b) => b - a) : [...ATTRITION_MILESTONES_DEFAULT];
}
