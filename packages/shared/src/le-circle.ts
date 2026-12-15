/**
 * Hội viên Le Circle (chốt 15/12/2026): ba hạng Silver / Gold / Platinum, giảm 5% / 10% / 15% tiền phòng khi đặt trực tiếp.
 * Hạng do PMS tính từ lịch sử lưu trú đã trả phòng trong một khoảng thời gian gần đây (mặc định 24 tháng).
 * Ngưỡng hạng, điểm và quy tắc cộng dồn công ty chưa chốt: để trong biến môi trường, mặc định:
 *   Silver từ 1 lần lưu trú, Gold từ 10 đêm, Platinum từ 30 đêm; không cộng dồn với ưu đãi khác (lấy mức có lợi hơn).
 * Mức giảm không tự trừ vào giá đặt web: lễ tân đối chiếu giấy tờ khi nhận phòng rồi mới áp (tránh mạo danh bằng số điện thoại).
 */
export const LE_CIRCLE_TIERS = ['SILVER', 'GOLD', 'PLATINUM'] as const;
export type LeCircleTier = (typeof LE_CIRCLE_TIERS)[number];
export const LE_CIRCLE_LABEL: Record<LeCircleTier, string> = { SILVER: 'Silver', GOLD: 'Gold', PLATINUM: 'Platinum' };

export interface LeCircleConfig {
  enabled: boolean;
  windowMonths: number;
  /** ngưỡng mỗi hạng: đủ số lần lưu trú HOẶC đủ số đêm */
  thresholds: Record<LeCircleTier, { stays: number; nights: number }>;
  /** mức giảm tiền phòng, phần vạn (500 = 5%) */
  discountBp: Record<LeCircleTier, number>;
  /** true: cộng thêm vào ưu đãi khác; false (mặc định): chỉ lấy mức có lợi hơn */
  stack: boolean;
}

export function leCircleConfig(env: Record<string, string | undefined> = {}): LeCircleConfig {
  const n = (v: string | undefined, d: number, max: number) => {
    const x = Number(v ?? d);
    return Number.isInteger(x) && x >= 0 && x <= max ? x : d;
  };
  return {
    enabled: env.LE_CIRCLE_ENABLED !== 'off',
    windowMonths: n(env.LE_CIRCLE_WINDOW_MONTHS, 24, 120) || 24,
    thresholds: {
      SILVER: { stays: n(env.LE_CIRCLE_SILVER_STAYS, 1, 100), nights: n(env.LE_CIRCLE_SILVER_NIGHTS, 1, 1000) },
      GOLD: { stays: n(env.LE_CIRCLE_GOLD_STAYS, 4, 100), nights: n(env.LE_CIRCLE_GOLD_NIGHTS, 10, 1000) },
      PLATINUM: { stays: n(env.LE_CIRCLE_PLATINUM_STAYS, 10, 100), nights: n(env.LE_CIRCLE_PLATINUM_NIGHTS, 30, 1000) },
    },
    discountBp: { SILVER: n(env.LE_CIRCLE_SILVER_BP, 500, 5000), GOLD: n(env.LE_CIRCLE_GOLD_BP, 1000, 5000), PLATINUM: n(env.LE_CIRCLE_PLATINUM_BP, 1500, 5000) },
    stack: env.LE_CIRCLE_STACK === 'on',
  };
}

/** Hạng cao nhất đạt được; 0 lần lưu trú = chưa có hạng. Ngưỡng 0 coi như không dùng tiêu chí đó. */
export function leCircleTier(stats: { stays: number; nights: number }, cfg: LeCircleConfig): LeCircleTier | null {
  if (!cfg.enabled || stats.stays <= 0) return null;
  for (const t of [...LE_CIRCLE_TIERS].reverse()) {
    const th = cfg.thresholds[t];
    if ((th.stays > 0 && stats.stays >= th.stays) || (th.nights > 0 && stats.nights >= th.nights)) return t;
  }
  return null;
}

/** Số tiền giảm trên tiền phòng (VND, làm tròn xuống), có xét ưu đãi khác đang áp (otherDiscount). */
export function leCircleDiscount(roomAmount: bigint, tier: LeCircleTier | null, cfg: LeCircleConfig, otherDiscount = 0n): bigint {
  if (!tier || roomAmount <= 0n) return 0n;
  const d = (roomAmount * BigInt(cfg.discountBp[tier])) / 10_000n;
  if (cfg.stack) return d;
  return d > otherDiscount ? d - otherDiscount : 0n;
}

/** Tiến tới hạng kế tiếp: còn thiếu bao nhiêu lần lưu trú / đêm (null khi đã Platinum). */
export function leCircleNext(stats: { stays: number; nights: number }, cfg: LeCircleConfig) {
  const cur = leCircleTier(stats, cfg);
  const idx = cur ? LE_CIRCLE_TIERS.indexOf(cur) + 1 : 0;
  const next = LE_CIRCLE_TIERS[idx];
  if (!next) return null;
  const th = cfg.thresholds[next];
  return { tier: next, staysLeft: Math.max(0, th.stays - stats.stays), nightsLeft: Math.max(0, th.nights - stats.nights) };
}
