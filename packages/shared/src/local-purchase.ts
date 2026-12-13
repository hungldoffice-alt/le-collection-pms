/**
 * Phase 122: mua hàng của người trực tiếp sản xuất / bán không có hoá đơn (hải sản, rau quả của nông dân, ngư dân).
 * Chứng từ được trừ khi tính thuế TNDN: Bảng kê thu mua hàng hoá, dịch vụ không có hoá đơn mẫu 02/TNDN (Thông tư 20/2026/TT-BTC
 * hướng dẫn Nghị định 320/2025/NĐ-CP, thay mẫu 01/TNDN của Thông tư 78/2014/TT-BTC) kèm chứng từ thanh toán.
 */
export const LOCAL_PURCHASE_CATEGORIES = ['AGRI_FISHERY_PRODUCER', 'HANDICRAFT_PRODUCER', 'SCRAP_COLLECTOR', 'HOUSEHOLD_ASSET', 'SMALL_HOUSEHOLD_BUSINESS'] as const;
export type LocalPurchaseCategoryCode = (typeof LOCAL_PURCHASE_CATEGORIES)[number];
export const LOCAL_PURCHASE_CATEGORY_LABEL: Record<LocalPurchaseCategoryCode, string> = {
  AGRI_FISHERY_PRODUCER: 'Nông, lâm, thuỷ sản do người sản xuất, đánh bắt trực tiếp bán ra',
  HANDICRAFT_PRODUCER: 'Đồ thủ công (mây, tre, cói…) của người làm trực tiếp',
  SCRAP_COLLECTOR: 'Phế liệu của người trực tiếp thu nhặt',
  HOUSEHOLD_ASSET: 'Đồ dùng, tài sản của hộ gia đình, cá nhân trực tiếp bán',
  SMALL_HOUSEHOLD_BUSINESS: 'Hộ, cá nhân kinh doanh doanh thu dưới ngưỡng chịu thuế GTGT',
};
/** Số căn cước / định danh cá nhân 12 số */
export const CCCD_RE = /^\d{12}$/;
/** Mặc định: mua của cùng một người bán trong ngày từ 5 triệu đồng phải trả không dùng tiền mặt mới được trừ */
export const DEFAULT_NONCASH_THRESHOLD_VND = 5_000_000n;

/** Trả tiền mặt cho cùng người bán, cùng ngày, tổng (gồm lần này) từ ngưỡng: không được trừ khi tính thuế TNDN */
export function cashNotDeductible(payMethod: 'CASH' | 'BANK', sameDayTotal: bigint, threshold: bigint = DEFAULT_NONCASH_THRESHOLD_VND): boolean {
  return payMethod === 'CASH' && sameDayTotal >= threshold;
}

/** Che số căn cước trên màn hình: chỉ hiện 4 số cuối */
export const maskCccd = (v: string) => (v.length > 4 ? '•'.repeat(v.length - 4) + v.slice(-4) : v);
