/**
 * Phase 157: chống lạm dụng mã khuyến mãi, điểm thưởng và giảm giá tay.
 * - Mã dùng một lần mỗi khách / chỉ cho lần ở đầu tiên: đối chiếu khách theo số giấy tờ chuẩn hoá và số điện thoại E.164
 *   trên mọi lần ở trong chuỗi (không dựa vào tài khoản / hồ sơ khách, vì một người có thể tạo nhiều hồ sơ).
 * - Trần tích / dùng điểm mỗi ngày cho một ví.
 * - Thu ngân giảm giá tay trên quá X% số folio / bill đã thanh toán trong ca thì cảnh báo.
 */
export const PROMO_REDEMPTION_RULES = ['UNLIMITED', 'ONCE_PER_GUEST', 'FIRST_STAY'] as const;
export type PromoRedemptionRule = (typeof PROMO_REDEMPTION_RULES)[number];
export const PROMO_REDEMPTION_RULE_LABEL: Record<PromoRedemptionRule, string> = {
  UNLIMITED: 'Không giới hạn',
  ONCE_PER_GUEST: 'Mỗi khách một lần',
  FIRST_STAY: 'Chỉ lần ở đầu tiên',
};
export const promoRuleLimited = (r: string | null | undefined) => r === 'ONCE_PER_GUEST' || r === 'FIRST_STAY';

export interface PromoIdentity {
  phoneE164: string | null;
  idNumberNorm: string | null;
}
/** Hai danh tính trùng khi cùng số giấy tờ chuẩn hoá hoặc cùng số điện thoại E.164 */
export function sameIdentity(a: PromoIdentity, b: PromoIdentity): ('ID' | 'PHONE')[] {
  const out: ('ID' | 'PHONE')[] = [];
  if (a.idNumberNorm && b.idNumberNorm && a.idNumberNorm === b.idNumberNorm) out.push('ID');
  if (a.phoneE164 && b.phoneE164 && a.phoneE164 === b.phoneE164) out.push('PHONE');
  return out;
}

export interface ConcentrationInput {
  settled: number;
  discounted: number;
  /** phần trăm, mặc định 5 */
  thresholdPct: number;
  /** số folio / bill tối thiểu trong ca mới xét (ca quá ít bill thì 1 lần giảm đã vượt 5%) */
  minSettled: number;
}
/** Tỷ lệ folio / bill có giảm giá tay trên số đã thanh toán trong ca; vượt ngưỡng (lớn hơn, không bằng) thì cảnh báo */
export function promoConcentration(x: ConcentrationInput): { ratioPct: number | null; breach: boolean } {
  if (x.settled <= 0) return { ratioPct: null, breach: false };
  const ratioPct = Math.round((x.discounted * 10000) / x.settled) / 100;
  return { ratioPct, breach: x.settled >= x.minSettled && x.discounted * 100 > x.thresholdPct * x.settled };
}

export interface VelocityCaps {
  earnMaxPoints: bigint;
  earnMaxFolios: number;
  burnMaxValue: bigint;
  burnMaxCount: number;
}
export const LOYALTY_VELOCITY_DEFAULT: VelocityCaps = { earnMaxPoints: 20_000n, earnMaxFolios: 5, burnMaxValue: 5_000_000n, burnMaxCount: 3 };

/** Tích điểm: lý do giữ lại chờ duyệt, hoặc null nếu trong trần (0 = không giới hạn) */
export function earnVelocityReason(today: { count: number; points: bigint }, add: bigint, caps: VelocityCaps): string | null {
  if (caps.earnMaxFolios > 0 && today.count + 1 > caps.earnMaxFolios) return `Ví đã tích điểm ${today.count} lần hôm nay (trần ${caps.earnMaxFolios} lần / ngày)`;
  if (caps.earnMaxPoints > 0n && today.points + add > caps.earnMaxPoints) return `Tích thêm ${add} điểm vượt trần ${caps.earnMaxPoints} điểm / ngày (đã tích ${today.points})`;
  return null;
}
/** Dùng điểm: lý do chặn, hoặc null nếu trong trần (0 = không giới hạn) */
export function burnVelocityReason(today: { count: number; value: bigint }, add: bigint, caps: VelocityCaps): string | null {
  if (caps.burnMaxCount > 0 && today.count + 1 > caps.burnMaxCount) return `Ví đã dùng điểm ${today.count} lần hôm nay (trần ${caps.burnMaxCount} lần / ngày)`;
  if (caps.burnMaxValue > 0n && today.value + add > caps.burnMaxValue) return `Dùng thêm ${add} ₫ điểm thưởng vượt trần ${caps.burnMaxValue} ₫ / ngày (đã dùng ${today.value} ₫)`;
  return null;
}
