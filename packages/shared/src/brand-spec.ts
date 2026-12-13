/**
 * Phase 147: danh mục quy chuẩn thương hiệu cho đồ vải, nội thất (FF&E), sơn / vật liệu hoàn thiện, thiết bị điện lạnh,
 * thiết bị vệ sinh, cây cảnh quan. Mỗi quy chuẩn có mã, phiên bản; mặt hàng kho gắn mã quy chuẩn. Yêu cầu mua cho dự án
 * cải tạo có mặt hàng lệch quy chuẩn (OFF_SPEC) bị gắn cờ, phải ghi lý do và người có quyền miễn mới duyệt được.
 */
export const BRAND_SPEC_CATEGORIES = ['LINEN', 'FFE', 'FINISH', 'HVAC', 'PLUMBING', 'LIGHTING', 'LANDSCAPE', 'AMENITY', 'OTHER'] as const;
export type BrandSpecCategory = (typeof BRAND_SPEC_CATEGORIES)[number];
export const BRAND_SPEC_CATEGORY_LABEL: Record<BrandSpecCategory, string> = {
  LINEN: 'Đồ vải (ga, gối, khăn)',
  FFE: 'Nội thất, trang thiết bị (FF&E)',
  FINISH: 'Sơn, vật liệu hoàn thiện',
  HVAC: 'Điều hoà, thông gió',
  PLUMBING: 'Thiết bị vệ sinh, cấp thoát nước',
  LIGHTING: 'Đèn, thiết bị điện',
  LANDSCAPE: 'Cây, cảnh quan',
  AMENITY: 'Đồ dùng phòng khách (amenity)',
  OTHER: 'Khác',
};

export type SpecStatus = 'ON_SPEC' | 'OFF_SPEC' | 'NOT_GOVERNED';
export const SPEC_STATUS_LABEL: Record<SpecStatus, string> = {
  ON_SPEC: 'Đúng quy chuẩn',
  OFF_SPEC: 'Lệch quy chuẩn',
  NOT_GOVERNED: 'Không thuộc danh mục quy chuẩn',
};

/** Mã quy chuẩn: chữ hoa, số, gạch ngang / gạch dưới, 3–40 ký tự (vd LIN-SHEET-K-T300) */
export const BRAND_SPEC_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;

/**
 * Trạng thái một mặt hàng so với danh mục:
 * - gắn mã quy chuẩn đang hiệu lực → ON_SPEC
 * - gắn mã đã ngừng / không có, hoặc thuộc nhóm quy chuẩn mà chưa gắn mã → OFF_SPEC
 * - không thuộc nhóm nào → NOT_GOVERNED
 */
export function specStatusOf(item: { brandSpecCode: string | null; specCategory: string | null }, activeCodes: ReadonlySet<string>): SpecStatus {
  if (item.brandSpecCode) return activeCodes.has(item.brandSpecCode) ? 'ON_SPEC' : 'OFF_SPEC';
  return item.specCategory ? 'OFF_SPEC' : 'NOT_GOVERNED';
}

/** Thuộc tính quy chuẩn dạng cặp tên / giá trị: tên 1–40, giá trị 1–120 ký tự, tối đa 20 dòng, tên không trùng */
export function validSpecAttributes(attrs: unknown): attrs is { key: string; value: string }[] {
  if (!Array.isArray(attrs) || attrs.length > 20) return false;
  const seen = new Set<string>();
  for (const a of attrs) {
    if (!a || typeof a !== 'object') return false;
    const { key, value } = a as { key?: unknown; value?: unknown };
    if (typeof key !== 'string' || typeof value !== 'string') return false;
    const k = key.trim().toLowerCase();
    if (!k || k.length > 40 || !value.trim() || value.length > 120 || seen.has(k)) return false;
    seen.add(k);
  }
  return true;
}
