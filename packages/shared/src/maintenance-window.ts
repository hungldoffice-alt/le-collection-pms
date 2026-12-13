/**
 * Phase 145: cửa sổ bảo trì có lịch. Báo trước 30 phút trên mọi phiên đang mở; trong cửa sổ hệ thống chỉ cho xem
 * (danh sách khách đang ở, sơ đồ phòng, liên hệ khẩn cấp…), thao tác ghi trả 503 MAINTENANCE_READ_ONLY.
 */
export const MAINTENANCE_NOTICE_MINUTES = 30;
export const MAINTENANCE_MAX_MINUTES = 12 * 60;

export interface WindowTimes {
  startsAt: Date;
  endsAt: Date;
  endedAt?: Date | null;
  cancelledAt?: Date | null;
}

export type MaintenancePhase = 'SCHEDULED' | 'COUNTDOWN' | 'ACTIVE' | 'ENDED' | 'CANCELLED';
export const MAINTENANCE_PHASE_LABEL: Record<MaintenancePhase, string> = {
  SCHEDULED: 'Đã lên lịch',
  COUNTDOWN: 'Sắp bảo trì',
  ACTIVE: 'Đang bảo trì (chỉ xem)',
  ENDED: 'Đã kết thúc',
  CANCELLED: 'Đã huỷ',
};

/** Trạng thái của một cửa sổ tại thời điểm `now` */
export function maintenancePhase(w: WindowTimes, now: Date, noticeMinutes = MAINTENANCE_NOTICE_MINUTES): MaintenancePhase {
  if (w.cancelledAt) return 'CANCELLED';
  const end = w.endedAt && w.endedAt < w.endsAt ? w.endedAt : w.endsAt;
  if (now >= end) return 'ENDED';
  if (now >= w.startsAt) return 'ACTIVE';
  if (w.startsAt.getTime() - now.getTime() <= noticeMinutes * 60_000) return 'COUNTDOWN';
  return 'SCHEDULED';
}

/** Còn bao nhiêu giây tới mốc (bắt đầu khi đếm ngược, kết thúc khi đang bảo trì); không âm */
export function secondsUntil(target: Date, now: Date) {
  return Math.max(0, Math.ceil((target.getTime() - now.getTime()) / 1000));
}

/** "mm:ss" hoặc "h:mm:ss" cho băng đếm ngược */
export function fmtCountdown(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`;
}

/**
 * Thao tác ghi vẫn cho phép khi đang bảo trì: đăng nhập / đăng xuất / vé realtime / đánh dấu đã xem ghi chú phát hành
 * (không đổi dữ liệu nghiệp vụ) và chính các lệnh điều khiển bảo trì (để quản trị kết thúc sớm).
 */
export const MAINTENANCE_WRITE_ALLOW: readonly RegExp[] = [
  /^\/api\/auth\/(login|logout|refresh|socket-ticket|me\/release|mfa\/verify)$/,
  /^\/api\/system\/maintenance(\/|$)/,
  /^\/api\/health(\/|$)/,
];
export const isMaintenanceSafeWrite = (path: string) => MAINTENANCE_WRITE_ALLOW.some((r) => r.test(path));
