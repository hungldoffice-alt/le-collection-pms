/**
 * Khuyến mãi giá phòng (Phase 33): quy tắc cộng dồn và giá sàn, dùng chung cho API và màn hình báo giá.
 *
 * - Mã không cộng dồn (stackable = false) chỉ dùng một mình: chọn kèm mã khác là lỗi, không tự chọn hộ.
 * - Các mã cộng dồn áp lần lượt theo priority (nhỏ trước, cùng priority theo mã), mỗi mã tính trên giá còn lại.
 * - Phần trăm làm tròn xuống tiền giảm (khách không được giảm quá mức), số tiền cố định không vượt giá còn lại.
 * - Giá sau khuyến mãi không thấp hơn giá sàn của hạng phòng; giá gốc đã dưới sàn thì giữ nguyên, không giảm thêm.
 *   Muốn bán dưới sàn phải nhập giá tay và quản lý duyệt (FO.RES.RATE.FLOOR), không đi qua mã khuyến mãi.
 */
export interface PromoRule {
  code: string;
  kind: 'PERCENT' | 'AMOUNT';
  valueBp: number;
  amount: bigint;
  stackable: boolean;
  priority: number;
}

export interface PromoResult {
  rate: bigint;
  discount: bigint;
  applied: { code: string; discount: bigint }[];
  floorApplied: boolean;
}

/** Lỗi cộng dồn (chuỗi tiếng Việt) hoặc null nếu bộ mã dùng chung được */
export function promoStackingError(promos: Pick<PromoRule, 'code' | 'stackable'>[]): string | null {
  const seen = new Set<string>();
  for (const p of promos) {
    if (seen.has(p.code)) return `Mã ${p.code} bị nhập hai lần`;
    seen.add(p.code);
  }
  if (promos.length < 2) return null;
  const solo = promos.find((p) => !p.stackable);
  return solo ? `Mã ${solo.code} không dùng chung với mã khuyến mãi khác` : null;
}

export function orderPromotions<T extends Pick<PromoRule, 'code' | 'priority'>>(promos: T[]): T[] {
  return [...promos].sort((a, b) => a.priority - b.priority || a.code.localeCompare(b.code));
}

export function applyPromotions(rate: bigint, promos: PromoRule[], floor?: bigint | null): PromoResult {
  const err = promoStackingError(promos);
  if (err) throw new RangeError(err);
  if (rate < 0n) throw new RangeError('Giá âm');
  let cur = rate;
  const applied: PromoResult['applied'] = [];
  for (const p of orderPromotions(promos)) {
    let d = p.kind === 'PERCENT' ? (cur * BigInt(p.valueBp)) / 10000n : p.amount;
    if (d > cur) d = cur;
    if (d < 0n) d = 0n;
    cur -= d;
    applied.push({ code: p.code, discount: d });
  }
  const min = floor && floor > 0n ? (rate < floor ? rate : floor) : 0n;
  const floorApplied = cur < min;
  if (floorApplied) {
    // Trả bớt phần giảm từ mã áp sau cùng trở lên để giá đúng bằng sàn
    let back = min - cur;
    for (let i = applied.length - 1; i >= 0 && back > 0n; i--) {
      const r = applied[i].discount < back ? applied[i].discount : back;
      applied[i] = { ...applied[i], discount: applied[i].discount - r };
      back -= r;
    }
    cur = min;
  }
  return { rate: cur, discount: rate - cur, applied, floorApplied };
}
