/**
 * Phase 178: chia lợi nhuận hợp đồng hợp tác kinh doanh (BCC), liên doanh, hợp đồng quản lý.
 * Thác chia theo thứ tự: doanh thu thuần -> GOP -> phí quản lý (phí cơ bản + phí khuyến khích) -> quỹ thay thế FF&E
 * -> lợi nhuận được chia -> bù lỗ kỳ trước (nếu hợp đồng có) -> chia các bên theo tỉ lệ.
 * Mọi số tiền là đồng (bigint), tỉ lệ là phần vạn (bp, 10000 = 100%).
 */
import { allocate } from './money';

export const PROFIT_SHARE_KINDS = ['BCC', 'JV', 'HMA'] as const;
export type ProfitShareKind = (typeof PROFIT_SHARE_KINDS)[number];
export const PROFIT_SHARE_KIND_LABEL: Record<ProfitShareKind, string> = {
  BCC: 'Hợp tác kinh doanh (BCC)',
  JV: 'Liên doanh, cùng góp vốn',
  HMA: 'Hợp đồng quản lý (chủ đầu tư khác)',
};

export const PARTNER_ROLES = ['OPERATOR', 'INVESTOR', 'OWNER'] as const;
export type PartnerRole = (typeof PARTNER_ROLES)[number];
export const PARTNER_ROLE_LABEL: Record<PartnerRole, string> = { OPERATOR: 'Bên vận hành', INVESTOR: 'Bên góp vốn', OWNER: 'Chủ sở hữu' };

export const BASE_FEE_ON = ['REVENUE', 'GOP'] as const;
export type BaseFeeOn = (typeof BASE_FEE_ON)[number];
export const BASE_FEE_ON_LABEL: Record<BaseFeeOn, string> = { REVENUE: 'trên doanh thu thuần', GOP: 'trên GOP' };

export const PROFIT_SHARE_STATUS_LABEL = { ISSUED: 'Đã chốt', VOID: 'Đã huỷ' } as const;

export interface ProfitShareTerms {
  baseFeeBp: number;
  baseFeeOn: BaseFeeOn;
  /** phí khuyến khích trên GOP điều chỉnh (GOP − phí cơ bản), chỉ khi tỉ suất GOP đạt ngưỡng */
  incentiveFeeBp: number;
  incentiveHurdleBp: number;
  ffeReserveBp: number;
  lossCarryForward: boolean;
}

export interface ProfitShareInput {
  revenue: bigint;
  /** chi phí trực tiếp + chi phí cố định tại cơ sở (+ phân bổ chi phí công ty nếu hợp đồng tính) */
  operatingCost: bigint;
  /** lỗ chưa bù mang sang từ kỳ trước (số dương) */
  lossIn: bigint;
}

export interface WaterfallStep { key: string; label: string; amount: bigint }

export interface ProfitShareResult {
  revenue: bigint;
  operatingCost: bigint;
  gop: bigint;
  gopMarginBp: number | null;
  baseFee: bigint;
  incentiveFee: bigint;
  incentiveEligible: boolean;
  ffeReserve: bigint;
  /** lợi nhuận được chia trước bù lỗ (có thể âm) */
  ndp: bigint;
  lossIn: bigint;
  lossUsed: bigint;
  lossOut: bigint;
  /** phần thiếu không mang sang (hợp đồng không bù lỗ, kỳ lỗ): các bên tự bù theo hợp đồng */
  shortfall: bigint;
  distributable: bigint;
  steps: WaterfallStep[];
}

const pos = (v: bigint) => (v > 0n ? v : 0n);
const bp = (v: bigint, rate: number) => (v * BigInt(rate)) / 10000n;

export function assertTerms(t: ProfitShareTerms) {
  for (const [k, v] of Object.entries({ baseFeeBp: t.baseFeeBp, incentiveFeeBp: t.incentiveFeeBp, incentiveHurdleBp: t.incentiveHurdleBp, ffeReserveBp: t.ffeReserveBp }))
    if (!Number.isInteger(v) || v < 0 || v > 10000) throw new RangeError(`${k} phải là số nguyên 0–10000`);
}

/** Tính thác chia một kỳ */
export function profitShareWaterfall(input: ProfitShareInput, t: ProfitShareTerms): ProfitShareResult {
  assertTerms(t);
  const revenue = input.revenue;
  const operatingCost = input.operatingCost;
  const gop = revenue - operatingCost;
  const gopMarginBp = revenue > 0n ? Number((gop * 10000n) / revenue) : null;
  const baseFee = bp(t.baseFeeOn === 'REVENUE' ? pos(revenue) : pos(gop), t.baseFeeBp);
  const agop = gop - baseFee;
  const incentiveEligible = t.incentiveFeeBp > 0 && gopMarginBp !== null && gopMarginBp >= t.incentiveHurdleBp && agop > 0n;
  const incentiveFee = incentiveEligible ? bp(agop, t.incentiveFeeBp) : 0n;
  const ffeReserve = bp(pos(revenue), t.ffeReserveBp);
  const ndp = gop - baseFee - incentiveFee - ffeReserve;
  const lossIn = t.lossCarryForward ? pos(input.lossIn) : 0n;
  let distributable = 0n, lossUsed = 0n, lossOut = 0n, shortfall = 0n;
  if (t.lossCarryForward) {
    if (ndp <= 0n) { lossOut = lossIn - ndp; }
    else { lossUsed = ndp < lossIn ? ndp : lossIn; lossOut = lossIn - lossUsed; distributable = ndp - lossUsed; }
  } else {
    distributable = pos(ndp);
    shortfall = ndp < 0n ? -ndp : 0n;
  }
  const steps: WaterfallStep[] = [
    { key: 'revenue', label: 'Doanh thu thuần', amount: revenue },
    { key: 'operatingCost', label: 'Chi phí hoạt động', amount: -operatingCost },
    { key: 'gop', label: 'GOP', amount: gop },
    { key: 'baseFee', label: 'Phí quản lý cơ bản', amount: -baseFee },
    { key: 'incentiveFee', label: 'Phí quản lý khuyến khích', amount: -incentiveFee },
    { key: 'ffeReserve', label: 'Quỹ thay thế FF&E', amount: -ffeReserve },
    { key: 'ndp', label: 'Lợi nhuận được chia trước bù lỗ', amount: ndp },
    ...(t.lossCarryForward ? [{ key: 'lossUsed', label: 'Bù lỗ kỳ trước', amount: -lossUsed }] : []),
    { key: 'distributable', label: 'Lợi nhuận chia các bên', amount: distributable },
  ];
  return { revenue, operatingCost, gop, gopMarginBp, baseFee, incentiveFee, incentiveEligible, ffeReserve, ndp, lossIn, lossUsed, lossOut, shortfall, distributable, steps };
}

export interface PartnerShare { key: string; shareBp: number }

/** Tỉ lệ các bên phải cộng đúng 100% (10000 bp), mỗi bên > 0 */
export function validateShares(partners: readonly PartnerShare[]): string | null {
  if (partners.length < 2) return 'Cần ít nhất 2 bên';
  if (partners.some((p) => !Number.isInteger(p.shareBp) || p.shareBp <= 0)) return 'Tỉ lệ mỗi bên phải lớn hơn 0';
  if (new Set(partners.map((p) => p.key)).size !== partners.length) return 'Tên các bên bị trùng';
  const sum = partners.reduce((a, p) => a + p.shareBp, 0);
  return sum === 10000 ? null : `Tỉ lệ các bên cộng ${sum / 100}%, phải đúng 100%`;
}

/** Chia lợi nhuận theo tỉ lệ, phần lẻ đồng theo phần dư lớn nhất: tổng các phần đúng bằng số được chia */
export function splitDistributable(amount: bigint, partners: readonly PartnerShare[]): { key: string; shareBp: number; amount: bigint }[] {
  const parts = allocate(pos(amount), partners.map((p) => BigInt(p.shareBp)));
  return partners.map((p, i) => ({ key: p.key, shareBp: p.shareBp, amount: parts[i] }));
}

/** Kỳ YYYY-MM -> ngày đầu, ngày cuối */
export function periodRange(period: string): { from: string; to: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new RangeError('Kỳ phải dạng YYYY-MM');
  const [y, m] = period.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, '0')}` };
}

/** Kỳ nằm trong thời hạn hợp đồng (theo tháng) */
export function periodInContract(period: string, start: string, end: string | null): boolean {
  const { from, to } = periodRange(period);
  return to >= start && (!end || from <= end);
}
