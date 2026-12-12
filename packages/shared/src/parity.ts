/**
 * Phase 110: giá ngang bằng (rate parity) giữa web đặt phòng trực tiếp và OTA, nguồn meta-search và chi phí.
 * Giá OTA của chính mình do người nhập (tay / CSV), hệ thống không tự lấy giá và không đẩy giá lên OTA (OneCMS chỉ đọc).
 */

export const OTA_CHANNELS = ['BOOKING', 'AGODA', 'EXPEDIA', 'TRIP', 'TRAVELOKA', 'AIRBNB', 'OTHER'] as const;
export type OtaChannel = (typeof OTA_CHANNELS)[number];
export const OTA_CHANNEL_LABEL: Record<OtaChannel, string> = {
  BOOKING: 'Booking.com', AGODA: 'Agoda', EXPEDIA: 'Expedia', TRIP: 'Trip.com', TRAVELOKA: 'Traveloka', AIRBNB: 'Airbnb', OTHER: 'OTA khác',
};

/**
 * Web trực tiếp có đắt hơn OTA quá ngưỡng không. toleranceBp = 0: giá web không được cao hơn giá OTA đồng nào;
 * 100 = cho cao hơn tối đa 1%. diffBp > 0 là web đắt hơn.
 */
export function parityCheck(direct: bigint, ota: bigint, toleranceBp = 0): { breach: boolean; diffBp: number } {
  if (direct <= 0n || ota <= 0n) return { breach: false, diffBp: 0 };
  const diffBp = Number(((direct - ota) * 10_000n) / ota);
  return { breach: direct * 10_000n > ota * BigInt(10_000 + Math.max(0, toleranceBp)), diffBp };
}

/** Kênh OTA rẻ nhất trong các giá quan sát còn hiệu lực */
export function lowestOta<T extends { channel: string; rate: bigint }>(obs: T[]): T | null {
  let best: T | null = null;
  for (const o of obs) if (o.rate > 0n && (!best || o.rate < best.rate)) best = o;
  return best;
}

export const META_CHANNELS = ['GOOGLE_HOTEL_ADS', 'TRIPADVISOR_META'] as const;
export type MetaChannel = (typeof META_CHANNELS)[number];
export const META_CHANNEL_LABEL: Record<MetaChannel, string> = { GOOGLE_HOTEL_ADS: 'Google Hotel Ads', TRIPADVISOR_META: 'Tripadvisor' };
export const META_COST_MODELS = ['CPC', 'COMMISSION', 'FREE'] as const;
export type MetaCostModel = (typeof META_COST_MODELS)[number];
export const META_COST_MODEL_LABEL: Record<MetaCostModel, string> = { CPC: 'Trả theo lượt bấm (CPC)', COMMISSION: 'Hoa hồng khi khách ở', FREE: 'Liên kết miễn phí' };

const GOOGLE_SRC = new Set(['google', 'googlehotelads', 'google_hotel_ads', 'gha', 'hpa', 'googlehpa']);
const GOOGLE_ALWAYS = new Set(['googlehotelads', 'google_hotel_ads', 'gha', 'hpa', 'googlehpa']);
const TA_SRC = new Set(['tripadvisor', 'tripconnect', 'ta', 'tripadvisor_meta']);
const TA_ALWAYS = new Set(['tripconnect', 'tripadvisor_meta']);
const META_MEDIUM = new Set(['meta', 'metasearch', 'meta-search', 'hotelads', 'hotel_ads', 'hpa', 'gha', 'cpc', 'ppc', 'cpa', 'free_booking_links', 'fbl', 'tripconnect', 'instant_booking']);

/**
 * Nguồn meta-search của một đặt phòng từ thẻ UTM trên đường dẫn về web đặt phòng (khai báo trong trang quản trị Google / Tripadvisor,
 * vd utm_source=google&utm_medium=metasearch). google / organic (tìm kiếm thường) không tính; google / cpc là quảng cáo tìm kiếm thường,
 * chỉ tính là Hotel Ads khi utm_campaign có chữ "hotel".
 */
export function metaChannelOf(r: { utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null }): MetaChannel | null {
  const src = (r.utmSource ?? '').trim().toLowerCase();
  const med = (r.utmMedium ?? '').trim().toLowerCase();
  const camp = (r.utmCampaign ?? '').trim().toLowerCase();
  if (!src) return null;
  if (GOOGLE_ALWAYS.has(src)) return 'GOOGLE_HOTEL_ADS';
  if (TA_ALWAYS.has(src)) return 'TRIPADVISOR_META';
  if (GOOGLE_SRC.has(src) && META_MEDIUM.has(med)) {
    if ((med === 'cpc' || med === 'ppc') && !camp.includes('hotel')) return null;
    return 'GOOGLE_HOTEL_ADS';
  }
  if (TA_SRC.has(src) && META_MEDIUM.has(med)) return 'TRIPADVISOR_META';
  return null;
}

/** Chi phí kênh meta-search trong kỳ: CPC = tiền bấm đã nhập; hoa hồng = doanh thu phòng × tỷ lệ; miễn phí = 0 */
export function metaCost(model: MetaCostModel | string, x: { cpcCost: bigint; revenue: bigint; commissionBp: number }): bigint {
  if (model === 'COMMISSION') return (x.revenue * BigInt(x.commissionBp) + 5_000n) / 10_000n;
  if (model === 'CPC') return x.cpcCost;
  return 0n;
}

/** Tỷ lệ chi phí trên doanh thu, phần trăm hai số lẻ */
export const costRatioPct = (cost: bigint, revenue: bigint) => (revenue > 0n ? Number((cost * 10_000n) / revenue) / 100 : null);
