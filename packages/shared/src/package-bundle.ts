/**
 * Phase 143: gói trải nghiệm liên cơ sở (phòng + spa / ăn uống / đưa đón do cơ sở anh em cùng công ty cung cấp).
 * - Night Audit vẫn tách giá gói thành dòng folio theo bộ phận của từng thành phần (VAT, phí phục vụ theo bộ phận đó)
 *   ở cơ sở bán: hoá đơn và tờ khai thuế không đổi (cùng một pháp nhân).
 * - Thành phần do cơ sở khác cung cấp sinh "quyền sử dụng" (entitlement). Khi cơ sở cung cấp ghi đã phục vụ, doanh thu
 *   phần đó chuyển sang cơ sở cung cấp trên sổ quản trị (Nợ doanh thu cơ sở bán / Có doanh thu cơ sở cung cấp, cùng tài
 *   khoản, cùng bộ phận): tổng công ty không đổi, lãi lỗ từng cơ sở đúng nơi làm ra dịch vụ.
 * - Hết hạn không dùng: doanh thu ở lại cơ sở bán.
 */
export const ENTITLEMENT_STATUSES = ['OPEN', 'REDEEMED', 'EXPIRED', 'VOID'] as const;
export type EntitlementStatus = (typeof ENTITLEMENT_STATUSES)[number];
export const ENTITLEMENT_STATUS_LABEL: Record<EntitlementStatus, string> = { OPEN: 'Chưa dùng', REDEEMED: 'Đã phục vụ', EXPIRED: 'Hết hạn', VOID: 'Đã huỷ' };

/** Bộ phận folio được bán trong gói liên cơ sở */
export const CROSS_PROPERTY_DEPARTMENTS = ['SPA', 'FB_FOOD', 'FB_BEVERAGE', 'TRANSFER', 'TOUR'] as const;

/**
 * Chia số tiền một dòng gói đã ghi (net, chưa thuế) cho số lượt quyền sử dụng: chia đều, lượt cuối nhận phần lẻ.
 * qty ≥ 1.
 */
export function splitEntitlementNet(net: bigint, qty: number): bigint[] {
  const n = Math.max(1, Math.floor(qty));
  const each = net / BigInt(n);
  const out = Array.from({ length: n }, () => each);
  out[n - 1] += net - each * BigInt(n);
  return out;
}

/** Hạn dùng: ngày trả phòng + số ngày ân hạn (mặc định 0 = phải dùng trong kỳ ở, tính cả ngày trả phòng) */
export function entitlementValidUntil(checkOut: string, graceDays = 0): string {
  const d = new Date(`${checkOut}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(0, graceDays));
  return d.toISOString().slice(0, 10);
}

export const isEntitlementExpired = (validUntil: string, businessDate: string) => businessDate > validUntil;
