/**
 * Phase 135: chặn giá mua bất thường trên đơn mua (PO) và phiếu nhận hàng (GRN).
 * Mỗi dòng so với giá trần trong hợp đồng / bảng giá nhà cung cấp còn hiệu lực và với giá bình quân gia quyền
 * các lần nhập trong 90 ngày (theo cơ sở; cơ sở chưa nhập thì lấy cả chuỗi). Vượt trần, hoặc cao hơn bình quân
 * quá 8%, thì dòng bị giữ cho tới khi quản trị hệ thống hoặc kế toán trưởng duyệt (PC.PRICE.OVERRIDE).
 */
export const PRICE_HOLD_REASONS = ['ABOVE_CEILING', 'SPIKE_OVER_AVG'] as const;
export type PriceHoldReason = (typeof PRICE_HOLD_REASONS)[number];
export const PRICE_HOLD_REASON_LABEL: Record<PriceHoldReason, string> = { ABOVE_CEILING: 'Vượt giá trần hợp đồng', SPIKE_OVER_AVG: 'Cao hơn giá bình quân 90 ngày' };

export const PRICE_HOLD_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type PriceHoldStatus = (typeof PRICE_HOLD_STATUSES)[number];
export const PRICE_HOLD_STATUS_LABEL: Record<PriceHoldStatus, string> = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt giá', REJECTED: 'Từ chối' };
export const PRICE_HOLD_STAGE_LABEL: Record<string, string> = { PO: 'Đơn mua', GRN: 'Nhận hàng' };

export interface PriceGuardConfig {
  enabled: boolean;
  /** ngưỡng tăng so với bình quân, phần vạn (800 = 8%) */
  spikeBp: number;
  windowDays: number;
}

export function priceGuardConfig(env: Record<string, string | undefined> = {}): PriceGuardConfig {
  const pct = Number(env.PRICE_SPIKE_PCT ?? 8);
  const days = Number(env.PRICE_AVG_WINDOW_DAYS ?? 90);
  return {
    enabled: env.PRICE_GUARD !== 'off',
    spikeBp: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? Math.round(pct * 100) : 800,
    windowDays: Number.isInteger(days) && days >= 7 && days <= 365 ? days : 90,
  };
}

const SCALE = 10000n;
/** Số lượng thập phân (chuỗi, tối đa 4 chữ số lẻ) → số nguyên ×10000 */
export function qtyScaled(q: string | number): bigint {
  const s = String(q).trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return 0n;
  const frac = (m[3] ?? '').padEnd(4, '0').slice(0, 4);
  const v = BigInt(m[2]) * SCALE + BigInt(frac || '0');
  return m[1] ? -v : v;
}

/** Giá bình quân gia quyền theo số lượng (làm tròn đến đồng); null khi chưa có lần nhập nào */
export function weightedAverageCost(rows: { qty: string | number; unitCost: bigint }[]): bigint | null {
  let q = 0n;
  let v = 0n;
  for (const r of rows) {
    const s = qtyScaled(r.qty);
    if (s <= 0n || r.unitCost < 0n) continue;
    q += s;
    v += s * r.unitCost;
  }
  if (q === 0n) return null;
  return (v + q / 2n) / q;
}

export interface PriceVariance {
  reasons: PriceHoldReason[];
  /** chênh so với bình quân, phần vạn (có thể âm); null khi chưa có bình quân */
  varianceBp: number | null;
  held: boolean;
}

export function priceVariance(p: { unitPrice: bigint; ceiling: bigint | null; avg: bigint | null }, spikeBp: number): PriceVariance {
  const reasons: PriceHoldReason[] = [];
  if (p.ceiling !== null && p.unitPrice > p.ceiling) reasons.push('ABOVE_CEILING');
  let varianceBp: number | null = null;
  if (p.avg !== null && p.avg > 0n) {
    const diff = p.unitPrice - p.avg;
    varianceBp = Number((diff * SCALE) / p.avg);
    if (diff * SCALE > p.avg * BigInt(spikeBp)) reasons.push('SPIKE_OVER_AVG');
  }
  return { reasons, varianceBp, held: reasons.length > 0 };
}

/** Duyệt giá đã có có che được giá này không: đã duyệt và giá này không cao hơn giá đã duyệt */
export function priceHoldCovers(h: { status: string; unitPrice: bigint }, price: bigint): boolean {
  return h.status === 'APPROVED' && price <= h.unitPrice;
}
