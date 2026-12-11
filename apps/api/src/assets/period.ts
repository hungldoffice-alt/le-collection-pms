import { addDays, type IsoDate } from '@lc/shared';

/** Tháng kế toán dạng YYYY-MM */
export const monthIndex = (p: string) => Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7)) - 1;
export const fromIndex = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
export const monthsBetween = (a: string, b: string) => monthIndex(b) - monthIndex(a);
export const prevPeriod = (p: string) => fromIndex(monthIndex(p) - 1);
export const nextPeriod = (p: string) => fromIndex(monthIndex(p) + 1);
export const firstDay = (p: string) => `${p}-01` as IsoDate;
export const lastDay = (p: string) => addDays(firstDay(nextPeriod(p)), -1);

/**
 * Khấu hao / phân bổ đường thẳng theo tháng của một tài sản cho tháng thứ idx (0 = tháng bắt đầu):
 * mỗi tháng = (nguyên giá − hao mòn đầu kỳ) / số tháng, làm tròn xuống; tháng cuối nhận phần còn lại để hết đúng nguyên giá.
 */
export function monthlyAmount(cost: bigint, openingAccum: bigint, months: number, idx: number, remaining: bigint): bigint {
  if (remaining <= 0n || idx < 0) return 0n;
  if (idx >= months - 1) return remaining;
  const m = (cost - openingAccum) / BigInt(months);
  return m < remaining ? m : remaining;
}
