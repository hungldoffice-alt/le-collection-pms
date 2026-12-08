/**
 * Yêu cầu nhanh của QR concierge trong phòng: dùng chung cho API (kiểm tra mã) và trang khách (nhãn Việt/Anh).
 * Thêm yêu cầu mới chỉ cần thêm một dòng ở đây.
 */
export type ConciergeKind = 'HOUSEKEEPING' | 'MAINTENANCE' | 'FNB' | 'SPA' | 'FRONT_DESK';

export interface ConciergePreset {
  code: string;
  kind: ConciergeKind;
  vi: string;
  en: string;
  /** Khách nên chọn giờ (dọn phòng, báo thức, taxi) */
  askTime?: boolean;
}

export const CONCIERGE_PRESETS: ConciergePreset[] = [
  { code: 'TOWELS', kind: 'HOUSEKEEPING', vi: 'Thêm khăn tắm', en: 'Extra towels' },
  { code: 'CLEAN_ROOM', kind: 'HOUSEKEEPING', vi: 'Dọn phòng', en: 'Clean my room', askTime: true },
  { code: 'WATER', kind: 'HOUSEKEEPING', vi: 'Thêm nước uống', en: 'Drinking water' },
  { code: 'AMENITIES', kind: 'HOUSEKEEPING', vi: 'Bổ sung đồ dùng phòng tắm', en: 'Toiletries refill' },
  { code: 'PILLOW', kind: 'HOUSEKEEPING', vi: 'Thêm gối, chăn', en: 'Extra pillow or blanket' },
  { code: 'TURNDOWN', kind: 'HOUSEKEEPING', vi: 'Chuẩn bị giường buổi tối', en: 'Turndown service', askTime: true },
  { code: 'AIRCON', kind: 'MAINTENANCE', vi: 'Điều hoà', en: 'Air conditioning' },
  { code: 'WATER_ISSUE', kind: 'MAINTENANCE', vi: 'Nước, vòi sen', en: 'Water or shower' },
  { code: 'POWER', kind: 'MAINTENANCE', vi: 'Điện, đèn', en: 'Lights or power' },
  { code: 'WIFI', kind: 'MAINTENANCE', vi: 'Wi-Fi', en: 'Wi-Fi' },
  { code: 'ROOM_SERVICE', kind: 'FNB', vi: 'Gọi món tại phòng', en: 'In-room dining' },
  { code: 'SPA_BOOKING', kind: 'SPA', vi: 'Đặt lịch spa', en: 'Book a spa treatment', askTime: true },
  { code: 'LATE_CHECKOUT', kind: 'FRONT_DESK', vi: 'Trả phòng muộn', en: 'Late check-out', askTime: true },
  { code: 'TAXI', kind: 'FRONT_DESK', vi: 'Gọi xe, đưa đón', en: 'Taxi or transfer', askTime: true },
  { code: 'WAKE_UP', kind: 'FRONT_DESK', vi: 'Báo thức', en: 'Wake-up call', askTime: true },
  { code: 'LUGGAGE', kind: 'FRONT_DESK', vi: 'Hỗ trợ hành lý', en: 'Luggage help' },
  { code: 'OTHER', kind: 'FRONT_DESK', vi: 'Yêu cầu khác', en: 'Something else' },
];

export const CONCIERGE_KIND_LABEL: Record<ConciergeKind, { vi: string; en: string }> = {
  HOUSEKEEPING: { vi: 'Buồng phòng', en: 'Housekeeping' },
  MAINTENANCE: { vi: 'Kỹ thuật', en: 'Maintenance' },
  FNB: { vi: 'Ẩm thực', en: 'Dining' },
  SPA: { vi: 'Spa', en: 'Spa' },
  FRONT_DESK: { vi: 'Lễ tân', en: 'Front desk' },
};

export const conciergePreset = (code: string) => CONCIERGE_PRESETS.find((p) => p.code === code);
