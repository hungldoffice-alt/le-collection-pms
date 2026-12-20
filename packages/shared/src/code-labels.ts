/**
 * Rà UX 21/12: nguồn đặt phòng, phân khúc lưu trong danh mục bằng mã tiếng Anh (DIRECT, CORPORATE, TA...) hiện thẳng ra màn hình.
 * Hiện tên tiếng Việt cho các mã chuẩn; tên do cơ sở tự đặt (Booking.com, Agoda...); Walk-in cũng hiện "Khách vãng lai" giữ nguyên.
 */
const CODE_LABEL: Record<string, string> = {
  DIRECT: 'Trực tiếp',
  CORPORATE: 'Doanh nghiệp',
  TA: 'Đại lý lữ hành',
  TO: 'Công ty lữ hành',
  AGENT: 'Đại lý',
  GROUP: 'Đoàn',
  MICE: 'Sự kiện (MICE)',
  MICE_GROUP: 'Đoàn sự kiện',
  WALK_IN: 'Khách vãng lai',
  WALKIN: 'Khách vãng lai',
  WEB: 'Website',
  PHONE: 'Điện thoại',
  EMAIL: 'Email',
  LEISURE: 'Du lịch',
  RETAIL: 'Khách lẻ',
  OTA_RETAIL: 'Khách lẻ qua OTA',
  WHOLESALE: 'Bán buôn',
  LONG_STAY: 'Lưu trú dài ngày',
  GOVERNMENT: 'Cơ quan nhà nước',
  COMPLIMENTARY: 'Miễn phí',
  HOUSE_USE: 'Nội bộ',
  OTHER: 'Khác',
};

/** Tên hiển thị của nguồn, phân khúc: mã chuẩn thì tiếng Việt, còn lại giữ nguyên. */
export function codeLabel(code: string | null | undefined): string {
  if (!code) return '';
  return CODE_LABEL[code.trim().toUpperCase().replace(/[\s-]+/g, '_')] ?? code;
}
