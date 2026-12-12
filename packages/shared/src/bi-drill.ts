/**
 * Phase 128: bảng điều hành nhiều chiều: Chuỗi → Pháp nhân → Cơ sở → Trung tâm lợi nhuận → Kênh.
 * Chỉ số tổng hợp, không dữ liệu cá nhân của khách.
 */
export const BI_LEVELS = ['chain', 'entity', 'property', 'center', 'channel'] as const;
export type BiLevel = (typeof BI_LEVELS)[number];
export const BI_LEVEL_LABEL: Record<BiLevel, string> = { chain: 'Toàn chuỗi', entity: 'Pháp nhân', property: 'Cơ sở', center: 'Trung tâm lợi nhuận', channel: 'Kênh bán' };

export const PROFIT_CENTERS = ['ROOMS', 'FB', 'SPA', 'LAUNDRY', 'WATER', 'OTHER'] as const;
export type ProfitCenter = (typeof PROFIT_CENTERS)[number];
export const PROFIT_CENTER_LABEL: Record<ProfitCenter, string> = { ROOMS: 'Phòng', FB: 'Ăn uống', SPA: 'Spa', LAUNDRY: 'Giặt là', WATER: 'Nhà máy nước', OTHER: 'Khác' };

/** Trung tâm lợi nhuận của một dòng folio (bộ phận USALI, bộ phận folio) */
export function profitCenterOf(usali: string, department: string): ProfitCenter {
  if (department === 'LAUNDRY') return 'LAUNDRY';
  if (usali === 'ROOMS') return 'ROOMS';
  if (usali === 'FB' || usali === 'MINIBAR') return 'FB';
  if (usali === 'SPA') return 'SPA';
  return 'OTHER';
}

/** Trung tâm lợi nhuận của hoá đơn nội bộ theo dịch vụ (nước bình 20L → nhà máy nước, đồ vải → giặt là) */
export const profitCenterOfIc = (service: string): ProfitCenter => (service === 'WATER_20L' ? 'WATER' : service === 'LAUNDRY_PIECE' ? 'LAUNDRY' : 'OTHER');

/** Kênh: nguồn đặt phòng; dòng không gắn đặt phòng (spa, nhà hàng khách vãng lai) gom vào "Khách vãng lai" */
export const WALK_IN_CHANNEL = 'Khách vãng lai, không qua đặt phòng';
export const INTERNAL_CHANNEL = 'Nội bộ giữa các cơ sở';
export const channelLabel = (channel: string | null | undefined) => (channel && channel.trim() ? channel.trim() : WALK_IN_CHANNEL);

/** Khoá dữ liệu cá nhân không bao giờ được có trong dữ liệu BI (so khớp không phân biệt hoa thường, bỏ gạch dưới) */
const PII_KEYS = new Set(['guestname', 'fullname', 'guest', 'guests', 'phone', 'guestphone', 'email', 'idnumber', 'idno', 'passport', 'passportno', 'dateofbirth', 'dob', 'address', 'guestid', 'occupants', 'nationalid', 'cccd']);
const norm = (k: string) => k.replace(/[_\-\s]/g, '').toLowerCase();
export const isPiiKey = (k: string) => PII_KEYS.has(norm(k));

/** Bỏ mọi khoá dữ liệu cá nhân (đệ quy) trước khi trả kết quả BI */
export function stripPii<T>(x: T): T {
  if (Array.isArray(x)) return x.map((v) => stripPii(v)) as T;
  if (x && typeof x === 'object' && !(x instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) if (!isPiiKey(k)) out[k] = stripPii(v);
    return out as T;
  }
  return x;
}

/** Đường dẫn các khoá dữ liệu cá nhân còn sót (dùng trong kiểm thử, chặn trước khi trả) */
export function findPii(x: unknown, path = '$'): string[] {
  if (Array.isArray(x)) return x.flatMap((v, i) => findPii(v, `${path}[${i}]`));
  if (x && typeof x === 'object' && !(x instanceof Date)) return Object.entries(x as Record<string, unknown>).flatMap(([k, v]) => [...(isPiiKey(k) ? [`${path}.${k}`] : []), ...findPii(v, `${path}.${k}`)]);
  return [];
}

/** Giới hạn thời gian mỗi câu truy vấn BI (ms), mặc định 15 giây, trong khoảng 1–120 giây */
export function biStatementTimeoutMs(v: string | undefined): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1000 && n <= 120_000 ? n : 15_000;
}

/** Tỷ trọng (%), 1 chữ số thập phân */
export const sharePct = (part: bigint, total: bigint) => (total > 0n ? Number((part * 1000n) / total) / 10 : null);
