/**
 * Phase 83: kỳ kiểm tra an toàn / thiết bị theo giờ Việt Nam (UTC+7, không đổi giờ mùa hè) và đánh giá số đo.
 * Ca: S1 06:00-14:00, S2 14:00-22:00, S3 22:00-06:00 (ca đêm tính cho ngày bắt đầu ca).
 */
export type InspectionFrequencyCode = 'SHIFT' | 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type InspectionKindCode = 'FIRE_EXTINGUISHER' | 'SMOKE_DETECTOR' | 'FIRE_ALARM' | 'EMERGENCY_LIGHT' | 'GENERATOR' | 'POOL' | 'OTHER';

export const INSPECTION_KIND_LABEL: Record<InspectionKindCode, string> = {
  FIRE_EXTINGUISHER: 'Bình chữa cháy',
  SMOKE_DETECTOR: 'Đầu báo khói',
  FIRE_ALARM: 'Tủ / chuông báo cháy',
  EMERGENCY_LIGHT: 'Đèn sự cố, lối thoát',
  GENERATOR: 'Máy phát điện',
  POOL: 'Hồ bơi',
  OTHER: 'Khác',
};
export const INSPECTION_FREQ_LABEL: Record<InspectionFrequencyCode, string> = { SHIFT: 'Mỗi ca', DAILY: 'Mỗi ngày', WEEKLY: 'Mỗi tuần', MONTHLY: 'Mỗi tháng' };

/** Mục cần kiểm cho từng loại (danh sách tick trên điện thoại) */
export const INSPECTION_CHECKLIST: Record<InspectionKindCode, string[]> = {
  FIRE_EXTINGUISHER: ['Kim áp suất ở vùng xanh', 'Chốt an toàn, niêm chì còn nguyên', 'Vỏ bình, vòi không nứt, không gỉ', 'Đúng vị trí, không bị che chắn', 'Tem kiểm định còn hạn'],
  SMOKE_DETECTOR: ['Đèn báo hoạt động', 'Không bị che phủ, bám bụi', 'Thử nút test có còi'],
  FIRE_ALARM: ['Tủ trung tâm không báo lỗi', 'Nguồn và ắc quy dự phòng bình thường', 'Nút nhấn khẩn cấp không hư hỏng'],
  EMERGENCY_LIGHT: ['Đèn exit sáng', 'Đèn sự cố sáng khi ngắt điện thử', 'Lối thoát không bị chắn'],
  GENERATOR: ['Mức nhiên liệu', 'Nhớt, nước làm mát đủ', 'Ắc quy khởi động bình thường', 'Chạy thử không tải (theo lịch)'],
  POOL: ['Đo pH', 'Đo clo dư (ppm)', 'Nước trong, không rác', 'Phao cứu sinh, biển báo độ sâu đủ'],
  OTHER: ['Bình thường'],
};

const VN_OFFSET_MS = 7 * 3600_000;
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Tuần ISO của một ngày (đã quy về giờ VN) */
function isoWeek(d: Date): { year: number; week: number } {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return { year: t.getUTCFullYear(), week: Math.ceil(((t.getTime() - y0.getTime()) / 86400_000 + 1) / 7) };
}

/** Khoá kỳ chứa thời điểm `at`: 2026-12-12#S2, 2026-12-12, 2026-W50, 2026-12 */
export function inspectionPeriodKey(freq: InspectionFrequencyCode, at: Date): string {
  const vn = new Date(at.getTime() + VN_OFFSET_MS);
  if (freq === 'SHIFT') {
    const h = vn.getUTCHours();
    if (h < 6) return `${ymd(new Date(vn.getTime() - 86400_000))}#S3`;
    return `${ymd(vn)}#${h < 14 ? 'S1' : h < 22 ? 'S2' : 'S3'}`;
  }
  if (freq === 'DAILY') return ymd(vn);
  if (freq === 'WEEKLY') {
    const w = isoWeek(vn);
    return `${w.year}-W${pad(w.week)}`;
  }
  return `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}`;
}

const SHIFT_HOURS: Record<string, string> = { S1: '06:00–14:00', S2: '14:00–22:00', S3: '22:00–06:00' };
/**
 * Khoá kỳ viết cho người đọc (trang quét tem, thông báo): "ca 14:00–22:00 ngày 12/12/2026", "ngày 12/12/2026",
 * "tuần 50 năm 2026", "tháng 12/2026". Khoá lạ thì trả nguyên văn.
 */
export function inspectionPeriodLabel(key: string): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})(?:#(S[123]))?$/.exec(key);
  if (day) return `${day[4] ? `ca ${SHIFT_HOURS[day[4]]} ` : ''}ngày ${day[3]}/${day[2]}/${day[1]}`;
  const week = /^(\d{4})-W(\d{2})$/.exec(key);
  if (week) return `tuần ${Number(week[2])} năm ${week[1]}`;
  const month = /^(\d{4})-(\d{2})$/.exec(key);
  if (month) return `tháng ${month[2]}/${month[1]}`;
  return key;
}

/** Mục "kim áp suất" trong danh sách tick của bình chữa cháy: cũng là số đo `pressureOk` gửi về máy chủ */
export const INSPECTION_GAUGE_ITEM = 'Kim áp suất ở vùng xanh';

/** Khoảng thời gian (UTC) của kỳ chứa `at` */
export function inspectionPeriodRange(freq: InspectionFrequencyCode, at: Date): { start: Date; end: Date } {
  const vn = new Date(at.getTime() + VN_OFFSET_MS);
  const day0 = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_OFFSET_MS; // 00:00 giờ VN
  if (freq === 'SHIFT') {
    const h = vn.getUTCHours();
    const startH = h < 6 ? -2 : h < 14 ? 6 : h < 22 ? 14 : 22;
    const start = day0 + startH * 3600_000;
    return { start: new Date(start), end: new Date(start + 8 * 3600_000) };
  }
  if (freq === 'DAILY') return { start: new Date(day0), end: new Date(day0 + 86400_000) };
  if (freq === 'WEEKLY') {
    const dow = vn.getUTCDay() || 7;
    const start = day0 - (dow - 1) * 86400_000;
    return { start: new Date(start), end: new Date(start + 7 * 86400_000) };
  }
  const start = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), 1) - VN_OFFSET_MS;
  const end = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + 1, 1) - VN_OFFSET_MS;
  return { start: new Date(start), end: new Date(end) };
}

/** Kỳ vừa kết thúc ngay trước `now` (để quét bỏ sót) */
export function previousInspectionPeriod(freq: InspectionFrequencyCode, now: Date): { key: string; start: Date; end: Date } {
  const cur = inspectionPeriodRange(freq, now);
  const prevAt = new Date(cur.start.getTime() - 1);
  return { key: inspectionPeriodKey(freq, prevAt), ...inspectionPeriodRange(freq, prevAt) };
}

export interface InspectionLimits {
  poolPhMin: number;
  poolPhMax: number;
  poolChlorineMin: number;
  poolChlorineMax: number;
  generatorFuelMinPct: number;
}
/** Ngưỡng mặc định thường dùng: pH 7,2-7,8; clo dư 1-3 ppm; nhiên liệu máy phát ≥ 50%. Chủ đầu tư chỉnh theo quy chuẩn bể bơi đang áp dụng (INSPECTION_* trong .env). */
export const DEFAULT_INSPECTION_LIMITS: InspectionLimits = { poolPhMin: 7.2, poolPhMax: 7.8, poolChlorineMin: 1, poolChlorineMax: 3, generatorFuelMinPct: 50 };

export interface InspectionReadings {
  ph?: number;
  chlorinePpm?: number;
  fuelPct?: number;
  pressureOk?: boolean;
}

/** Số đo ngoài ngưỡng => danh sách lý do bất thường (mã tiếng Việt ngắn). Thiếu số đo bắt buộc cũng là lỗi. */
export function evaluateInspectionReadings(kind: InspectionKindCode, r: InspectionReadings | null | undefined, lim: InspectionLimits = DEFAULT_INSPECTION_LIMITS): { missing: string[]; issues: string[] } {
  const missing: string[] = [];
  const issues: string[] = [];
  const has = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (kind === 'POOL') {
    if (!has(r?.ph)) missing.push('ph');
    else if (r!.ph! < lim.poolPhMin || r!.ph! > lim.poolPhMax) issues.push(`pH ${r!.ph} ngoài ${lim.poolPhMin}-${lim.poolPhMax}`);
    if (!has(r?.chlorinePpm)) missing.push('chlorinePpm');
    else if (r!.chlorinePpm! < lim.poolChlorineMin || r!.chlorinePpm! > lim.poolChlorineMax) issues.push(`Clo dư ${r!.chlorinePpm} ppm ngoài ${lim.poolChlorineMin}-${lim.poolChlorineMax}`);
  }
  if (kind === 'GENERATOR') {
    if (!has(r?.fuelPct)) missing.push('fuelPct');
    else if (r!.fuelPct! < lim.generatorFuelMinPct) issues.push(`Nhiên liệu ${r!.fuelPct}% dưới ${lim.generatorFuelMinPct}%`);
  }
  if (kind === 'FIRE_EXTINGUISHER' && r?.pressureOk === false) issues.push('Áp suất bình không đạt');
  return { missing, issues };
}
