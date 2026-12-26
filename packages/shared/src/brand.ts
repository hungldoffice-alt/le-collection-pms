/**
 * Quy chuẩn thương hiệu Le Collection, phiên bản 2.0 (13/12/2026, thay bản 1.0 ở phần khác nhau). Nguồn: docs/BRAND_GUIDELINE.md.
 * Mục "đã chốt" do Giám đốc quyết định: làm theo, không tự đổi. Đổi ở đây thì giao diện, bản in, tin nhắn khách và dữ liệu mẫu cùng đổi.
 */

/** Màu thương hiệu mẹ (đã chốt). Vàng là màu nhấn, không dùng làm nền lớn; vàng chuyển sắc chỉ cho logo trên màn hình. */
export const BRAND_COLORS = {
  teal: '#0A4C4B',
  gold: '#C9A24A',
  ivory: '#F4EEDF',
  ink: '#1E2A2A',
  goldGradient: ['#C89028', '#F0E888'] as const,
} as const;

/**
 * Quy chuẩn 2.0: logo công ty ba sắc (đã chốt). Nền sáng: vòng Teal, cánh trái Xanh rừng, cánh phải San hô đậm.
 * Nền tối / Teal: vòng Ngà, cánh trái Vàng sáng, cánh phải San hô sáng. Bản chuyển sắc chỉ dùng trên màn hình.
 */
export const TRI_COLOR_MARK = {
  light: { loop: '#0A4C4B', left: '#163626', right: '#D9603F' },
  dark: { loop: '#F4EEDF', left: '#E2BE6A', right: '#F2795B' },
} as const;

/** Quy chuẩn 2.0: bảng màu phụ (đã chốt) cho biểu đồ và ô thông tin, tối đa 20% bề mặt; không thay màu chính, không làm nền lớn. */
export const BRAND_SECONDARY = {
  sand: { name: 'Cát', hex: '#E8DCC6' },
  sea: { name: 'Biển', hex: '#4F8F8C' },
  moss: { name: 'Rêu', hex: '#6F7F4E' },
  sunset: { name: 'Hoàng hôn', hex: '#E59A62' },
  stone: { name: 'Đá', hex: '#8C8578' },
} as const;

/** Một số điện thoại chung cho cả hệ thống (đã chốt). Số 0972 932 666 là sai, không dùng. */
export const BRAND_PHONE = '+84 792 932 666';
/** Cách viết cho khách Việt trên ấn phẩm, web (đề xuất) */
export const BRAND_PHONE_DOMESTIC = '0792 932 666';
const WRONG_PHONE_DIGITS = ['0972932666', '84972932666'];
const digits = (s: string) => s.replace(/\D/g, '');
/** Số điện thoại đã bị thay (in nhầm trên biển cũ) */
export const isWrongBrandPhone = (s: string | null | undefined) => !!s && WRONG_PHONE_DIGITS.includes(digits(s));
/** Số hiển thị cho khách: số cấu hình nếu có và không phải số sai, không thì số chung */
export const brandPhone = (configured?: string | null) => (configured && configured.trim() && !isWrongBrandPhone(configured) ? configured.trim() : BRAND_PHONE);

export type BrandFamily = 'COMPANY' | 'FOREST' | 'CORAL' | 'CREAM_CORAL';
export interface UnitBrand {
  /** Tên thương hiệu đầy đủ (giữ "&", "Le" + dấu cách, giữ dấu tiếng Việt) */
  name: string;
  /** Viết ngắn */
  short: string;
  /** Dòng phụ trên logo chính thức (biển hiệu bỏ "Phú Quốc") */
  tagline: string;
  family: BrandFamily;
  /** Màu nền và màu chữ / logo theo quy chuẩn */
  bg: string;
  fg: string;
  /** Màu chữ nhỏ trên nền sáng (đủ tương phản) */
  text: string;
  /** Địa chỉ chuẩn (chỉ tiếng Việt) */
  address: string;
}

const PQ = 'Đặc khu Phú Quốc, Tỉnh An Giang';

/** Công ty mẹ: Teal + Vàng (giấy tờ, đồng phục, pháp lý) */
export const COMPANY_BRAND = {
  name: 'Le Collection',
  legalName: 'CÔNG TY TNHH LE COLLECTION',
  taxCode: '1702335369',
  bg: BRAND_COLORS.teal,
  fg: BRAND_COLORS.gold,
  address: `Tổ 3, Khu phố Cửa Lấp, ${PQ}`,
} as const;

/**
 * Đơn vị theo mã cơ sở. Le Garden và Le Lodge cùng bộ màu (phân biệt bằng tên); Le Boutique Hotel và Villa Jardin cùng dòng San hô;
 * Le Harmony là spa độc lập, nền Kem chữ San hô trầm.
 */
export const UNIT_BRANDS: Record<string, UnitBrand> = {
  LE_GARDEN: { name: 'Le Garden Resort & Spa Phú Quốc', short: 'Le Garden', tagline: 'RESORT & SPA', family: 'FOREST', bg: '#163626', fg: '#E2BE6A', text: '#163626', address: `Tổ 3, Khu phố Cửa Lấp, ${PQ}` },
  LE_LODGE: { name: 'Le Lodge & Glamping Cây Sao', short: 'Le Lodge', tagline: '& GLAMPING CÂY SAO', family: 'FOREST', bg: '#163626', fg: '#E2BE6A', text: '#163626', address: `Tổ 5, Ấp Cây Sao, ${PQ}` },
  LE_BOUTIQUE: { name: 'Le Boutique Hotel Phú Quốc', short: 'Le Boutique', tagline: 'HOTEL', family: 'CORAL', bg: '#F2795B', fg: '#FFFFFF', text: '#A8442C', address: `Khu phức hợp Bãi Trường, Khu phố Đường Bào, ${PQ}` },
  LE_JARDIN: { name: 'Le Boutique Villa Jardin', short: 'Villa Jardin', tagline: 'VILLA JARDIN', family: 'CORAL', bg: '#F2795B', fg: '#FFFFFF', text: '#A8442C', address: `PG15 Palm Garden, Bãi Trường, ${PQ}` },
  LE_HARMONY: { name: 'Le Harmony Spa & Wellness', short: 'Le Harmony', tagline: 'SPA & WELLNESS', family: 'CREAM_CORAL', bg: '#F7EFE3', fg: '#F2795B', text: '#A8442C', address: `Căn SV06-V01-V02, Khu phức hợp Bãi Trường, ${PQ}` },
};

export const unitBrand = (propertyId: string | null | undefined): UnitBrand | null => (propertyId && UNIT_BRANDS[propertyId]) || null;

/** Tương phản WCAG giữa hai màu hex (dùng kiểm quy chuẩn: chữ nhỏ cần ≥ 4,5 : 1) */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const h = hex.replace('#', '');
    const [r, g, bl] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
}
