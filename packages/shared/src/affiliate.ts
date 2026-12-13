import type { IsoDate } from './business-date';

/**
 * Phase 134: cộng tác viên giới thiệu khách (cá nhân hoặc tổ chức) và khấu trừ thuế TNCN khi chi hoa hồng.
 * Hoa hồng ghi "chờ ghi nhận" khi tạo đặt phòng có mã giới thiệu; chỉ thành "đủ điều kiện chi" khi khách đã trả phòng,
 * mọi folio đã đóng và phần chuyển công nợ đã thu đủ. Đặt phòng huỷ / không đến thì hoa hồng huỷ.
 *
 * Khấu trừ TNCN (cá nhân không ký hợp đồng lao động hoặc hợp đồng dưới 3 tháng):
 * - Cư trú: 10% trên mỗi lần chi từ ngưỡng trở lên. Ngưỡng 2.000.000 đồng/lần (TT 111/2013 Điều 25.1.i) đến 30/6/2026;
 *   từ 01/7/2026 là 5.000.000 đồng/lần (Nghị định 253/2026/NĐ-CP khoản 2 Điều 50). Đổi được bằng PIT_WITHHOLD_THRESHOLD_VND.
 * - Không cư trú: 20% mọi lần chi (PIT_NONRESIDENT_BP).
 * - Tổ chức: không khấu trừ TNCN (xuất hoá đơn cho cơ sở).
 * - Người đang có hợp đồng lao động với công ty: không chi ở đây, hoa hồng đi qua bảng lương (thuế luỹ tiến).
 */
export const AFFILIATE_KINDS = ['INDIVIDUAL', 'ORGANIZATION'] as const;
export type AffiliateKind = (typeof AFFILIATE_KINDS)[number];
export const AFFILIATE_KIND_LABEL: Record<AffiliateKind, string> = { INDIVIDUAL: 'Cá nhân', ORGANIZATION: 'Tổ chức' };

export const AFFILIATE_COMMISSION_STATUSES = ['PENDING_ACCRUAL', 'ELIGIBLE_FOR_PAYOUT', 'PAID', 'VOID'] as const;
export type AffiliateCommissionStatus = (typeof AFFILIATE_COMMISSION_STATUSES)[number];
export const AFFILIATE_COMMISSION_STATUS_LABEL: Record<AffiliateCommissionStatus, string> = {
  PENDING_ACCRUAL: 'Chờ khách trả phòng, thanh toán đủ', ELIGIBLE_FOR_PAYOUT: 'Đủ điều kiện chi', PAID: 'Đã chi', VOID: 'Huỷ',
};

export const PIT_REASONS = ['RESIDENT_10', 'NON_RESIDENT_20', 'BELOW_THRESHOLD', 'ORGANIZATION'] as const;
export type PitReason = (typeof PIT_REASONS)[number];
export const PIT_REASON_LABEL: Record<PitReason, string> = {
  RESIDENT_10: 'Cá nhân cư trú, từ ngưỡng trở lên: khấu trừ 10%', NON_RESIDENT_20: 'Cá nhân không cư trú: khấu trừ 20%', BELOW_THRESHOLD: 'Dưới ngưỡng khấu trừ', ORGANIZATION: 'Tổ chức: không khấu trừ TNCN',
};

/** Ngày bắt đầu ngưỡng 5 triệu (NĐ 253/2026/NĐ-CP) */
export const PIT_THRESHOLD_CHANGE_DATE = '2026-07-01';

export interface PitConfig {
  thresholdVnd: bigint;
  residentBp: number;
  nonResidentBp: number;
}

export function pitConfig(env: Record<string, string | undefined>, onDate: IsoDate): PitConfig {
  const t = env.PIT_WITHHOLD_THRESHOLD_VND;
  const thresholdVnd = t && /^\d{1,12}$/.test(t) ? BigInt(t) : onDate < PIT_THRESHOLD_CHANGE_DATE ? 2_000_000n : 5_000_000n;
  const nr = Number(env.PIT_NONRESIDENT_BP ?? 2000);
  return { thresholdVnd, residentBp: 1000, nonResidentBp: Number.isInteger(nr) && nr >= 0 && nr <= 5000 ? nr : 2000 };
}

export interface PitResult {
  rateBp: number;
  withheld: bigint;
  net: bigint;
  reason: PitReason;
}

/** Số thuế khấu trừ của một lần chi. Làm tròn đến đồng (nửa trở lên làm tròn lên). */
export function pitWithholding(p: { gross: bigint; kind: string; resident: boolean }, cfg: PitConfig): PitResult {
  const make = (rateBp: number, reason: PitReason): PitResult => {
    const withheld = p.gross > 0n && rateBp > 0 ? (p.gross * BigInt(rateBp) + 5000n) / 10000n : 0n;
    return { rateBp, withheld, net: p.gross - withheld, reason };
  };
  if (p.kind === 'ORGANIZATION') return make(0, 'ORGANIZATION');
  if (!p.resident) return make(cfg.nonResidentBp, 'NON_RESIDENT_20');
  if (p.gross >= cfg.thresholdVnd) return make(cfg.residentBp, 'RESIDENT_10');
  return make(0, 'BELOW_THRESHOLD');
}

/**
 * Chia nhỏ lần chi để né ngưỡng: lần này dưới ngưỡng nhưng cộng các lần chi cùng người trong 7 ngày thì đạt ngưỡng.
 * Chỉ cảnh báo (ghi vào sổ khấu trừ), không tự khấu trừ: luật tính theo từng lần chi.
 */
export function splitPaymentRisk(priorGrossIn7Days: bigint[], gross: bigint, threshold: bigint): boolean {
  if (gross >= threshold) return false;
  return priorGrossIn7Days.reduce((a, x) => a + x, gross) >= threshold;
}

export function affiliateCommissionAmount(base: bigint, bp: number): bigint {
  return base > 0n && bp > 0 ? (base * BigInt(bp)) / 10000n : 0n;
}

export type CommissionGate = 'ELIGIBLE' | 'VOID' | 'WAIT_CHECKOUT' | 'WAIT_FOLIO' | 'WAIT_AR';
export const COMMISSION_GATE_LABEL: Record<CommissionGate, string> = {
  ELIGIBLE: 'Đủ điều kiện', VOID: 'Đặt phòng huỷ / không đến', WAIT_CHECKOUT: 'Khách chưa trả phòng', WAIT_FOLIO: 'Còn folio chưa đóng', WAIT_AR: 'Phần công nợ chưa thu đủ',
};

/** Hoa hồng chỉ đủ điều kiện chi khi đã trả phòng, mọi folio đóng, công nợ của đặt phòng thu đủ */
export function commissionGate(r: { reservationStatus: string; openFolios: number; arOutstanding: bigint }): CommissionGate {
  if (r.reservationStatus === 'CANCELLED' || r.reservationStatus === 'NO_SHOW') return 'VOID';
  if (r.reservationStatus !== 'CHECKED_OUT') return 'WAIT_CHECKOUT';
  if (r.openFolios > 0) return 'WAIT_FOLIO';
  if (r.arOutstanding > 0n) return 'WAIT_AR';
  return 'ELIGIBLE';
}

/** Mã giới thiệu: chữ in hoa, số, gạch; 3–30 ký tự */
export function normalizeReferralCode(s: string | null | undefined): string | null {
  const c = (s ?? '').trim().toUpperCase().replace(/\s+/g, '');
  return /^[A-Z0-9_-]{3,30}$/.test(c) ? c : null;
}

/** Mã số thuế cá nhân hiện ra chỉ 3 số cuối */
export function maskTaxCode(s: string | null | undefined): string | null {
  if (!s) return null;
  return s.length <= 3 ? '•••' : '•'.repeat(s.length - 3) + s.slice(-3);
}
