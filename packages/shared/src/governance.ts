/**
 * Phase 97-99: hạn xử lý yêu cầu dữ liệu cá nhân, điểm sức khoẻ thiết bị, cờ đỏ bản tin điều hành.
 */

// ------------------------------------------------------------ Phase 97

export const PRIVACY_REQUEST_LABEL: Record<'ERASURE' | 'ACCESS' | 'WITHDRAW_CONSENT', string> = {
  ERASURE: 'Xoá / ẩn danh dữ liệu',
  ACCESS: 'Xem, nhận bản sao dữ liệu',
  WITHDRAW_CONSENT: 'Rút lại đồng ý',
};
export const PRIVACY_CHANNELS = ['EMAIL', 'PHONE', 'FRONT_DESK', 'LETTER', 'WEB'] as const;
/** Hạn xử lý yêu cầu (giờ) theo NĐ 13/2023: xoá dữ liệu 72 giờ; đặt lại bằng PRIVACY_REQUEST_SLA_HOURS */
export const PRIVACY_SLA_HOURS = 72;
export const privacyDueAt = (requestedAt: Date, hours = PRIVACY_SLA_HOURS) => new Date(requestedAt.getTime() + hours * 3_600_000);

// ------------------------------------------------------------ Phase 98

export const EQUIPMENT_TYPES = ['HVAC_CHILLER', 'GENERATOR', 'LAUNDRY_WASHER', 'RO_WATER', 'BOILER', 'ELEVATOR', 'POOL_PUMP', 'OTHER'] as const;
export type EquipmentType = (typeof EQUIPMENT_TYPES)[number];
export const EQUIPMENT_LABEL: Record<EquipmentType, string> = {
  HVAC_CHILLER: 'Chiller, điều hoà trung tâm',
  GENERATOR: 'Máy phát điện',
  LAUNDRY_WASHER: 'Máy giặt, sấy công nghiệp',
  RO_WATER: 'Hệ lọc nước RO',
  BOILER: 'Nồi hơi, bình nóng lạnh trung tâm',
  ELEVATOR: 'Thang máy',
  POOL_PUMP: 'Bơm, lọc hồ bơi',
  OTHER: 'Thiết bị khác',
};

/** Ngưỡng tự tạo phiếu kiểm tra phòng ngừa */
export const HEALTH_THRESHOLD = 60;

export interface HealthInput {
  /** tuổi thiết bị (tháng) và tuổi thọ dự kiến (tháng, thường là thời gian khấu hao) */
  ageMonths: number;
  lifeMonths: number;
  /** số ngày từ lần bảo dưỡng gần nhất (chưa bảo dưỡng thì tính từ ngày mua) và chu kỳ bảo dưỡng */
  daysSinceService: number;
  intervalDays: number;
  /** số phiếu sửa chữa 90 ngày qua */
  faults90: number;
}

/**
 * Điểm sức khoẻ 0-100 = 100 − tuổi (tối đa 30) − quá hạn bảo dưỡng (tối đa 35) − số lần hỏng 90 ngày (10 điểm mỗi lần, tối đa 35).
 * Trong chu kỳ bảo dưỡng trừ dần tới 10 điểm; quá chu kỳ trừ thêm theo tỷ lệ phần quá hạn.
 */
export function healthScore(x: HealthInput) {
  const age = 30 * Math.min(1, Math.max(0, x.ageMonths) / Math.max(1, x.lifeMonths));
  const ratio = Math.max(0, x.daysSinceService) / Math.max(1, x.intervalDays);
  const service = ratio <= 1 ? 10 * ratio : Math.min(35, 10 + 25 * (ratio - 1));
  const faults = Math.min(35, 10 * Math.max(0, x.faults90));
  const score = Math.max(0, Math.min(100, Math.round(100 - age - service - faults)));
  return { score, parts: { age: Math.round(age), service: Math.round(service), faults } };
}

// ------------------------------------------------------------ Phase 99

/** Giờ gửi bản tin điều hành (giờ Việt Nam, HH:MM); đổi bằng MORNING_BRIEFING_AT */
export const BRIEFING_DEFAULT_AT = '07:30';

/** Bản tin của ngày VN `day` đến hạn gửi chưa: đã qua giờ hẹn trong ngày đó */
export function briefingDue(now: Date, at = BRIEFING_DEFAULT_AT) {
  const vn = new Date(now.getTime() + 7 * 3_600_000);
  const [h, m] = at.split(':').map(Number);
  const day = vn.toISOString().slice(0, 10);
  return { day, due: vn.getUTCHours() * 60 + vn.getUTCMinutes() >= h * 60 + m };
}

/** % đạt chỉ tiêu ngày (chỉ tiêu tháng / số ngày trong tháng) */
export function dailyTarget(monthAmount: bigint, month: string) {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return monthAmount / BigInt(days);
}
