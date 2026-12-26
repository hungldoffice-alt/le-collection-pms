import type { IsoDate } from './business-date';

/**
 * Quỹ phòng giữ cho đối tác (allotment) có ba loại:
 * - SOFT: giữ mềm, phần chưa bán tự nhả khi qua cut-off, đối tác không trả gì.
 * - COMMIT: cam kết sản lượng. Nhả theo cut-off như SOFT, nhưng đối tác bảo đảm dùng tối thiểu commitBp của quỹ phòng trong kỳ;
 *   thiếu thì trả phòng-đêm thiếu × giá hợp đồng bình quân × penaltyBp.
 * - HARD: mua đứt. Không tự nhả; mỗi phòng-đêm không dùng trả giá đêm đó × penaltyBp, đêm này không bù cho đêm khác.
 */
export type AllotmentKindCode = 'SOFT' | 'HARD' | 'COMMIT';

export interface CommitCell {
  night: IsoDate;
  roomTypeId: string;
  rooms: number;
  picked: number;
  /** giá hợp đồng của đêm (đã theo mùa) */
  rate: bigint;
}
export interface CommitTerms {
  kind: AllotmentKindCode;
  commitBp: number | null;
  penaltyBp: number;
}
export interface CommitLine extends CommitCell {
  unused: number;
  /** HARD: tiền của ô này; COMMIT tính gộp cả kỳ nên bằng 0 */
  amount: bigint;
}
export interface CommitResult {
  contracted: number;
  picked: number;
  guaranteed: number;
  shortfall: number;
  /** giá bình quân theo số phòng của quỹ, làm tròn xuống đồng (để hiện) */
  avgRate: bigint;
  amount: bigint;
  /** phần trăm quỹ phòng đã dùng, phần vạn */
  usedBp: number;
  lines: CommitLine[];
}

export function commitCalc(t: CommitTerms, cells: readonly CommitCell[]): CommitResult {
  const contracted = cells.reduce((a, c) => a + c.rooms, 0);
  const picked = cells.reduce((a, c) => a + c.picked, 0);
  const value = cells.reduce((a, c) => a + c.rate * BigInt(c.rooms), 0n);
  const pen = BigInt(t.penaltyBp);
  const lines = cells.map((c) => {
    const unused = Math.max(0, c.rooms - c.picked);
    return { ...c, unused, amount: t.kind === 'HARD' ? (c.rate * BigInt(unused) * pen) / 10000n : 0n };
  });
  const base = { contracted, picked, avgRate: contracted ? value / BigInt(contracted) : 0n, usedBp: contracted ? Math.round((picked * 10000) / contracted) : 0, lines };
  if (t.kind === 'HARD') return { ...base, guaranteed: contracted, shortfall: lines.reduce((a, l) => a + l.unused, 0), amount: lines.reduce((a, l) => a + l.amount, 0n) };
  if (t.kind === 'SOFT') return { ...base, guaranteed: 0, shortfall: 0, amount: 0n };
  const guaranteed = Math.ceil((contracted * (t.commitBp ?? 0)) / 10000);
  const shortfall = Math.max(0, guaranteed - picked);
  // Nhân trước, chia sau: không cộng dồn sai số làm tròn của giá bình quân
  const amount = contracted ? (BigInt(shortfall) * value * pen) / (BigInt(contracted) * 10000n) : 0n;
  return { ...base, guaranteed, shortfall, amount };
}

export interface CommitPeriod {
  /** YYYY-MM, hoặc CONTRACT khi cam kết tính cho cả thời hạn */
  period: string;
  from: IsoDate;
  /** đêm cuối của kỳ (gồm cả) */
  to: IsoDate;
}

const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) as IsoDate;
};

/** Các kỳ chốt của hợp đồng: từng tháng trong hạn (tháng đầu, cuối có thể lẻ), hoặc một kỳ cho cả hợp đồng */
export function commitPeriods(kind: AllotmentKindCode, basis: string, from: IsoDate, to: IsoDate): CommitPeriod[] {
  if (kind === 'SOFT' || from > to) return [];
  if (kind === 'COMMIT' && basis === 'CONTRACT') return [{ period: 'CONTRACT', from, to }];
  const out: CommitPeriod[] = [];
  let [y, m] = from.split('-').map(Number);
  for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ) {
    const last = monthEnd(ym);
    out.push({ period: ym, from: ym === from.slice(0, 7) ? from : `${ym}-01`, to: last < to ? last : to });
    m === 12 ? ((y += 1), (m = 1)) : (m += 1);
    ym = `${y}-${String(m).padStart(2, '0')}`;
  }
  return out;
}

/** Thứ trong tuần của một đêm: 1 = thứ Hai … 7 = Chủ nhật */
export const isoWeekday = (d: IsoDate): number => new Date(`${d}T00:00:00Z`).getUTCDay() || 7;
