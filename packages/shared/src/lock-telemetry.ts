/**
 * Phase 151: theo dõi pin và kết nối khoá cửa thông minh. Khoá mất tín hiệu quá LOCK_OFFLINE_MINUTES là mất kết nối;
 * pin dưới LOCK_LOW_BATTERY_PCT là pin yếu. Lỗi mở phiếu kỹ thuật; khách sắp đến trong LOCK_ARRIVAL_WINDOW_HOURS thì phiếu
 * ưu tiên cao. Phòng có lỗi mất kết nối chưa được kỹ thuật xử lý xong không được hệ thống tự xếp cho khách.
 */
export const LOCK_FAULT_KINDS = ['OFFLINE', 'LOW_BATTERY'] as const;
export type LockFaultKind = (typeof LOCK_FAULT_KINDS)[number];
export const LOCK_FAULT_LABEL: Record<LockFaultKind, string> = { OFFLINE: 'Mất kết nối', LOW_BATTERY: 'Pin yếu' };
export const LOCK_HEALTH_LABEL: Record<string, string> = { ONLINE: 'Bình thường', LOW_BATTERY: 'Pin yếu', OFFLINE: 'Mất kết nối', UNKNOWN: 'Chưa có tín hiệu' };

export interface LockConfig {
  lowBatteryPct: number;
  offlineMinutes: number;
  arrivalWindowHours: number;
  /** giờ nhận phòng chuẩn HH:MM khi đặt phòng chưa có giờ đến dự kiến */
  checkInTime: string;
}
export const LOCK_DEFAULTS: LockConfig = { lowBatteryPct: 20, offlineMinutes: 30, arrivalWindowHours: 4, checkInTime: '14:00' };

export type LockHealth = 'ONLINE' | 'LOW_BATTERY' | 'OFFLINE' | 'UNKNOWN';

/** Tình trạng khoá tại thời điểm now. Mất kết nối ưu tiên hơn pin yếu. */
export function lockHealth(l: { batteryPct: number | null; lastHeartbeatAt: Date | null }, now: Date, cfg: LockConfig = LOCK_DEFAULTS): LockHealth {
  if (!l.lastHeartbeatAt) return 'UNKNOWN';
  if (now.getTime() - l.lastHeartbeatAt.getTime() > cfg.offlineMinutes * 60_000) return 'OFFLINE';
  if (l.batteryPct !== null && l.batteryPct < cfg.lowBatteryPct) return 'LOW_BATTERY';
  return 'ONLINE';
}

/** Các lỗi đang có theo tín hiệu cuối (có thể cả hai) */
export function lockFaults(l: { batteryPct: number | null; lastHeartbeatAt: Date | null }, now: Date, cfg: LockConfig = LOCK_DEFAULTS): LockFaultKind[] {
  const out: LockFaultKind[] = [];
  if (l.lastHeartbeatAt && now.getTime() - l.lastHeartbeatAt.getTime() > cfg.offlineMinutes * 60_000) out.push('OFFLINE');
  if (l.batteryPct !== null && l.batteryPct < cfg.lowBatteryPct) out.push('LOW_BATTERY');
  return out;
}

/** Giờ khách đến dự kiến (UTC) từ ngày đến (yyyy-mm-dd, giờ Việt Nam) và giờ đến HH:MM nếu có */
export function expectedArrival(checkIn: string, eta: string | null | undefined, cfg: LockConfig = LOCK_DEFAULTS): Date {
  const hm = eta && /^([01]\d|2[0-3]):[0-5]\d$/.test(eta) ? eta : cfg.checkInTime;
  return new Date(`${checkIn}T${hm}:00+07:00`);
}

/** Khách đến trong cửa sổ cảnh báo (đã quá giờ đến mà chưa nhận phòng vẫn tính) */
export function arrivalSoon(arrival: Date, now: Date, cfg: LockConfig = LOCK_DEFAULTS): boolean {
  return arrival.getTime() - now.getTime() <= cfg.arrivalWindowHours * 3600_000;
}

/** Kỹ thuật chỉ đóng được lỗi khi tín hiệu cuối đã ổn với đúng loại lỗi đó */
export function lockClearError(kind: LockFaultKind, l: { batteryPct: number | null; lastHeartbeatAt: Date | null }, now: Date, cfg: LockConfig = LOCK_DEFAULTS): string | null {
  const f = lockFaults(l, now, cfg);
  if (kind === 'OFFLINE' && (!l.lastHeartbeatAt || f.includes('OFFLINE'))) return 'Khoá vẫn chưa có tín hiệu trở lại. Kiểm tra khoá, bộ thu phát rồi thử lại.';
  if (kind === 'LOW_BATTERY' && f.includes('LOW_BATTERY')) return `Pin vẫn dưới ${cfg.lowBatteryPct}%. Thay pin rồi chờ khoá gửi tín hiệu mới.`;
  return null;
}
