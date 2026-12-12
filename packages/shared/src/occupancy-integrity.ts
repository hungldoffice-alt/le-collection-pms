/**
 * Phase 123: đối chiếu dấu hiệu phòng có người thật (mở khoá, buồng phòng, điện nước của phòng) với trạng thái trên PMS.
 * Phòng trống / đặt phòng đã huỷ, không đến, đã trả mà có khách mở khoá hoặc buồng phòng thấy đã có người dùng là dấu hiệu
 * ở chui không tính tiền (CRITICAL_UNBILLED_OCCUPANCY).
 */
export const OCCUPANCY_SIGNAL_KINDS = ['LOCK_GUEST', 'LOCK_STAFF_NIGHT', 'HK_FOUND_USED', 'HK_DIRTY_VACANT', 'UTILITY_SPIKE', 'KEY_NOT_REVOKED'] as const;
export type OccupancySignalKindCode = (typeof OCCUPANCY_SIGNAL_KINDS)[number];
export const OCCUPANCY_SIGNAL_LABEL: Record<OccupancySignalKindCode, string> = {
  LOCK_GUEST: 'Thẻ khách mở cửa phòng không có khách đang ở',
  LOCK_STAFF_NIGHT: 'Thẻ nhân viên / thẻ tổng mở phòng trống ban đêm',
  HK_FOUND_USED: 'Buồng phòng báo phòng trống có dấu hiệu đã có người ở',
  HK_DIRTY_VACANT: 'Phòng trống đã sạch bị chuyển sang bẩn',
  UTILITY_SPIKE: 'Điện / nước của phòng trống tăng bất thường',
  KEY_NOT_REVOKED: 'Thẻ phòng còn hiệu lực của đặt phòng đã huỷ / không đến / đã trả',
};
/** Dấu hiệu đủ mạnh để báo ngay (một mình đã là ở chui) */
export const CRITICAL_KINDS: OccupancySignalKindCode[] = ['LOCK_GUEST', 'LOCK_STAFF_NIGHT', 'HK_FOUND_USED', 'KEY_NOT_REVOKED'];
export const PMS_STATE_LABEL: Record<string, string> = { VACANT: 'Phòng trống', CANCELLED: 'Đặt phòng đã huỷ', NO_SHOW: 'Khách không đến', CHECKED_OUT: 'Khách đã trả phòng' };

/** Giờ địa phương (UTC+7) có nằm trong khung đêm "22-6" không */
export function isNightHour(at: Date, window = '22-6'): boolean {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(window.trim());
  const [from, to] = m ? [Number(m[1]), Number(m[2])] : [22, 6];
  const h = (at.getUTCHours() + 7) % 24;
  return from <= to ? h >= from && h < to : h >= from || h < to;
}

/** Mức dùng điện / nước của phòng trống so với bình quân phòng trống các ngày trước: tăng quá pct% và quá mức tối thiểu */
export function utilitySpike(usage: number, baseline: number, pct = 50, minUsage = 1): boolean {
  if (!(usage > minUsage)) return false;
  if (!(baseline > 0)) return usage > minUsage * 3;
  return usage > baseline * (1 + pct / 100);
}

/**
 * Mức độ của một phòng trong đêm theo các dấu hiệu: có dấu hiệu mạnh -> CRITICAL; từ hai loại dấu hiệu yếu khác nhau -> CRITICAL;
 * một dấu hiệu yếu -> MEDIUM (để giải trình, không báo động).
 */
export function roomSeverity(kinds: OccupancySignalKindCode[]): 'CRITICAL' | 'MEDIUM' | null {
  if (!kinds.length) return null;
  if (kinds.some((k) => CRITICAL_KINDS.includes(k))) return 'CRITICAL';
  return new Set(kinds).size >= 2 ? 'CRITICAL' : 'MEDIUM';
}
