/** Loại cơ sở trong chuỗi và năng lực đi kèm (có phòng lưu trú, có điểm bán F&B, có spa). */
export const PROPERTY_KINDS = {
  HOTEL: 'Khách sạn',
  RESORT: 'Resort',
  GLAMPING: 'Glamping',
  VILLA: 'Biệt thự',
  APARTMENT: 'Căn hộ dịch vụ',
  RESTAURANT: 'Nhà hàng',
  SPA: 'Spa',
} as const;
export type PropertyKindCode = keyof typeof PROPERTY_KINDS;

/** Có phòng lưu trú (đặt phòng, lễ tân, buồng phòng, Night Audit tiền phòng) */
export const hasRooms = (kind: string) => kind !== 'SPA' && kind !== 'RESTAURANT';
/** Có thể có điểm bán F&B (nhà hàng, bar, quán cà phê): mọi loại cơ sở, kể cả spa (vd K Coffee tại Le Harmony Spa) */
export const hasOutlets = (_kind: string) => true;

export const PROPERTY_STATUS = {
  SETUP: 'Đang thiết lập',
  ACTIVE: 'Đang hoạt động',
  SUSPENDED: 'Tạm ngưng',
  CLOSED: 'Đã đóng',
} as const;
export type PropertyStatusCode = keyof typeof PROPERTY_STATUS;

/** Chuyển trạng thái hợp lệ: đóng là cuối cùng (giữ dữ liệu chỉ xem) */
export const PROPERTY_TRANSITIONS: Record<PropertyStatusCode, PropertyStatusCode[]> = {
  SETUP: ['ACTIVE', 'CLOSED'],
  ACTIVE: ['SUSPENDED', 'CLOSED'],
  SUSPENDED: ['ACTIVE', 'CLOSED'],
  CLOSED: [],
};

/** Mã cơ sở: chữ in hoa, số, gạch dưới (vd LE_SUNRISE) */
export const PROPERTY_ID_RE = /^[A-Z][A-Z0-9_]{2,29}$/;

/** Tên ngắn mặc định từ mã: LE_SUNRISE -> Sunrise */
export const shortFromId = (id: string) =>
  id
    .replace(/^LE_/, '')
    .split('_')
    .filter(Boolean)
    .map((w) => w[0] + w.slice(1).toLowerCase())
    .join(' ');
