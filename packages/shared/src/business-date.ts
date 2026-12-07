/**
 * Ngày kinh doanh (business date) là ngày của từng cơ sở, dạng 'YYYY-MM-DD', tách biệt hoàn toàn với
 * created_at (UTC). Ngày kinh doanh chỉ chuyển sang ngày kế tiếp sau khi Night Audit hoàn tất.
 */
export type IsoDate = string;
const RE = /^\d{4}-\d{2}-\d{2}$/;

export function assertIsoDate(d: string): asserts d is IsoDate {
  if (!RE.test(d) || Number.isNaN(Date.parse(d + 'T00:00:00Z'))) throw new RangeError(`Ngày không hợp lệ: ${d}`);
}
export function addDays(d: IsoDate, n: number): IsoDate {
  assertIsoDate(d);
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
/** Danh sách các đêm lưu trú: từ ngày đến (gồm) tới ngày đi (không gồm). */
export function nightsBetween(checkIn: IsoDate, checkOut: IsoDate): IsoDate[] {
  assertIsoDate(checkIn);
  assertIsoDate(checkOut);
  if (checkOut <= checkIn) throw new RangeError('Ngày đi phải sau ngày đến');
  const out: IsoDate[] = [];
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) out.push(d);
  return out;
}
/** Chuyển 'YYYY-MM-DD' sang Date UTC nửa đêm để lưu cột DATE. */
export const toDbDate = (d: IsoDate): Date => (assertIsoDate(d), new Date(d + 'T00:00:00Z'));
export const fromDbDate = (d: Date): IsoDate => d.toISOString().slice(0, 10);
