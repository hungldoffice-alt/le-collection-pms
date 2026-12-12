/** Phase 55: cấu hình và hàm thuần cho lời mời nâng hạng phòng trước khi đến */
export const upsellCfg = () => ({
  /** Mời các đặt phòng đến trong khoảng [ngày kinh doanh + minDays, + maxDays] */
  minDays: Math.max(0, Number(process.env.UPSELL_MIN_DAYS ?? 1)),
  maxDays: Math.max(0, Number(process.env.UPSELL_MAX_DAYS ?? 2)),
  /** Giữ lại tối thiểu bấy nhiêu phòng trống của hạng cao hơn cho khách đặt mới */
  buffer: Math.max(0, Number(process.env.UPSELL_BUFFER_ROOMS ?? 2)),
  /** Phụ thu = chênh lệch giá công bố × (100 - giảm %) */
  discountPct: Math.min(90, Math.max(0, Number(process.env.UPSELL_DISCOUNT_PCT ?? 50))),
  /** Làm tròn phụ thu mỗi đêm */
  roundTo: BigInt(Math.max(1, Number(process.env.UPSELL_ROUND_VND ?? 10000))),
  /** Lời mời hết hạn sau bấy nhiêu giờ (và không quá 14:00 ngày đến) */
  expireHours: Math.max(1, Number(process.env.UPSELL_EXPIRE_HOURS ?? 24)),
  /** Tự tạo lời mời định kỳ (0 = chỉ khi lễ tân bấm) */
  intervalMs: Math.max(0, Number(process.env.UPSELL_INTERVAL_MS ?? 0)),
});

/** Hạng cao hơn kế tiếp: giá công bố lớn hơn, thấp nhất trong số đó */
export function nextTier<T extends { id: string; baseRate: bigint }>(from: T, types: T[]): T | null {
  const up = types.filter((t) => t.id !== from.id && t.baseRate > from.baseRate).sort((a, b) => (a.baseRate < b.baseRate ? -1 : a.baseRate > b.baseRate ? 1 : 0));
  return up[0] ?? null;
}

/** Phụ thu mỗi đêm, làm tròn lên theo roundTo; 0 nếu không chênh lệch */
export function upgradePrice(fromRate: bigint, toRate: bigint, discountPct: number, roundTo: bigint) {
  const diff = toRate - fromRate;
  if (diff <= 0n) return 0n;
  const raw = (diff * BigInt(100 - Math.round(discountPct))) / 100n;
  return ((raw + roundTo - 1n) / roundTo) * roundTo;
}
