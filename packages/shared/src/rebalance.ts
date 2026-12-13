/**
 * Phase 139: trước khi mua ngoài một mặt hàng sắp thiếu ở cơ sở A, xem các cơ sở cùng cụm (properties.cluster) có hàng dư
 * hoặc lô sắp hết hạn để điều chuyển trước.
 *
 * - Hàng dư của cơ sở cho: tồn vượt 1,5 lần điểm đặt hàng của chính cơ sở đó (điểm đặt hàng động = nhu cầu trong thời gian
 *   giao hàng + an toàn). Phần cho đi = tồn − 1,5 × điểm đặt hàng (làm tròn xuống), cơ sở cho vẫn giữ đủ 1,5 lần.
 * - Lô sắp hết hạn: còn hạn, hết hạn trong N ngày, phần cơ sở cho không kịp dùng trước hạn (tiêu hao bình quân × số ngày còn lại).
 * - Số đề xuất = min(phần cơ sở nhận cần, phần cơ sở cho được); ưu tiên lô sắp hết hạn, rồi cơ sở dư nhiều nhất.
 */

export const REBALANCE_REASONS = ['NEAR_EXPIRY', 'EXCESS'] as const;
export type RebalanceReason = (typeof REBALANCE_REASONS)[number];
export const REBALANCE_REASON_LABEL: Record<RebalanceReason, string> = { NEAR_EXPIRY: 'Lô sắp hết hạn', EXCESS: 'Tồn dư' };
export const TRANSFER_PROPOSAL_STATUSES = ['PROPOSED', 'ACCEPTED', 'DECLINED', 'CANCELLED'] as const;
export type TransferProposalStatus = (typeof TRANSFER_PROPOSAL_STATUSES)[number];
export const TRANSFER_PROPOSAL_STATUS_LABEL: Record<TransferProposalStatus, string> = { PROPOSED: 'Chờ cơ sở cho xác nhận', ACCEPTED: 'Đã chuyển kho', DECLINED: 'Cơ sở cho từ chối', CANCELLED: 'Đã huỷ' };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Phần tồn dư cho đi được: tồn − factor × điểm đặt hàng, không âm, làm tròn xuống tới 0,001 */
export function excessQty(onHand: number, reorderPoint: number, factor = 1.5): number {
  const keep = Math.max(0, reorderPoint) * factor;
  if (onHand <= keep) return 0;
  return Math.floor((onHand - keep) * 1000) / 1000;
}

export interface ExpiryLotLike {
  remaining: number;
  daysToExpiry: number; // ngày còn đến hạn (0 = hết hạn hôm nay: không cho)
}
/** Phần lô sắp hết hạn cơ sở cho không dùng kịp: tổng các lô còn ≤ windowDays, trừ phần tiêu hao dự kiến trước hạn (lô hạn sớm dùng trước) */
export function nearExpiryQty(lots: ExpiryLotLike[], avgDailyIssue: number, windowDays = 45): number {
  const near = lots.filter((l) => l.daysToExpiry > 0 && l.daysToExpiry <= windowDays && l.remaining > 0).sort((a, b) => a.daysToExpiry - b.daysToExpiry);
  let usedBefore = 0;
  let spare = 0;
  for (const l of near) {
    // tiêu hao tới ngày hết hạn của lô này, trừ phần đã tính cho lô trước
    const canUse = Math.max(0, avgDailyIssue * l.daysToExpiry - usedBefore);
    const use = Math.min(l.remaining, canUse);
    usedBefore += use;
    spare += l.remaining - use;
  }
  return Math.floor(spare * 1000) / 1000;
}

export interface Donor {
  propertyId: string;
  warehouseId: string;
  excess: number;
  nearExpiry: number;
  earliestExpiry: string | null;
}
export interface Proposal {
  fromPropertyId: string;
  fromWarehouseId: string;
  qty: number;
  reason: RebalanceReason;
  earliestExpiry: string | null;
}
/** Chia phần cần của cơ sở nhận cho các cơ sở cho: lô sắp hết hạn trước, rồi tồn dư lớn nhất */
export function proposeTransfers(need: number, donors: Donor[]): Proposal[] {
  let left = r3(Math.max(0, need));
  const out: Proposal[] = [];
  for (const d of [...donors].filter((x) => x.nearExpiry > 0).sort((a, b) => (a.earliestExpiry ?? '9999').localeCompare(b.earliestExpiry ?? '9999'))) {
    if (left <= 0) break;
    const q = r3(Math.min(left, d.nearExpiry));
    if (q > 0) {
      out.push({ fromPropertyId: d.propertyId, fromWarehouseId: d.warehouseId, qty: q, reason: 'NEAR_EXPIRY', earliestExpiry: d.earliestExpiry });
      left = r3(left - q);
    }
  }
  for (const d of [...donors].sort((a, b) => b.excess - a.excess)) {
    if (left <= 0) break;
    const already = out.filter((p) => p.fromWarehouseId === d.warehouseId).reduce((s, p) => s + p.qty, 0);
    const q = r3(Math.min(left, Math.max(0, d.excess - already)));
    if (q > 0) {
      out.push({ fromPropertyId: d.propertyId, fromWarehouseId: d.warehouseId, qty: q, reason: 'EXCESS', earliestExpiry: null });
      left = r3(left - q);
    }
  }
  return out;
}
