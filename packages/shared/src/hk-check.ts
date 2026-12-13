/**
 * 13/12/2026: buồng phòng chụp ảnh, quay video kiểm tra phòng trước khi dọn và báo lỗi phòng bằng ảnh.
 * Ảnh, video chụp thẳng bằng camera trên trang (không qua thư viện ảnh của điện thoại), gửi lên máy chủ, lưu riêng tư.
 * Báo lỗi phòng tự mở phiếu kỹ thuật (work order) kèm ảnh. Video tự xoá sau số ngày cài đặt, trừ khi lỗi còn đang sửa.
 */

export const HK_PRECLEAN_MODES = ['OFF', 'OPTIONAL', 'REQUIRED'] as const;
export type HkPrecleanMode = (typeof HK_PRECLEAN_MODES)[number];
export const HK_PRECLEAN_MODE_LABEL: Record<HkPrecleanMode, string> = {
  OFF: 'Tắt',
  OPTIONAL: 'Tuỳ chọn',
  REQUIRED: 'Bắt buộc với phòng khách vừa trả',
};

export const ROOM_DEFECT_CATEGORIES = ['ELECTRICAL', 'PLUMBING', 'AIRCON', 'FURNITURE', 'APPLIANCE', 'LINEN', 'SURFACE', 'PEST', 'SAFETY', 'OTHER'] as const;
export type RoomDefectCategory = (typeof ROOM_DEFECT_CATEGORIES)[number];
export const ROOM_DEFECT_CATEGORY_LABEL: Record<RoomDefectCategory, string> = {
  ELECTRICAL: 'Điện, đèn, ổ cắm',
  PLUMBING: 'Nước, bồn cầu, vòi sen',
  AIRCON: 'Điều hoà, quạt',
  FURNITURE: 'Giường, tủ, bàn ghế',
  APPLIANCE: 'TV, minibar, két, ấm đun',
  LINEN: 'Đồ vải (rách, ố)',
  SURFACE: 'Tường, sàn, trần, cửa',
  PEST: 'Côn trùng, mối mọt',
  SAFETY: 'Khoá cửa, báo cháy, an toàn',
  OTHER: 'Khác',
};

export const ROOM_DEFECT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type RoomDefectSeverity = (typeof ROOM_DEFECT_SEVERITIES)[number];
export const ROOM_DEFECT_SEVERITY_LABEL: Record<RoomDefectSeverity, string> = {
  LOW: 'Nhẹ, vẫn bán được',
  MEDIUM: 'Cần sửa trong ngày',
  HIGH: 'Nặng, ảnh hưởng khách',
};
/** Mức ưu tiên của phiếu kỹ thuật (WorkOrder.priority) theo mức lỗi */
export const defectWorkOrderPriority = (s: RoomDefectSeverity) => (s === 'HIGH' ? 'HIGH' : 'NORMAL');

/** Vị trí gợi ý trong phòng (vẫn gõ tự do được) */
export const ROOM_LOCATIONS = ['Phòng ngủ', 'Phòng tắm', 'Ban công', 'Lối vào', 'Khu bếp', 'Phòng khách', 'Hồ bơi riêng', 'Sân vườn'] as const;

/** Số ảnh, video tối đa mỗi lần kiểm tra / báo lỗi; video dài tối đa (giây) */
export const HK_MAX_MEDIA = 8;
export const HK_MAX_VIDEOS = 2;
export const HK_VIDEO_MAX_SECONDS = 30;
/** Ảnh chụp trên trang: cạnh dài tối đa (px) và chất lượng JPEG */
export const HK_PHOTO_MAX_EDGE = 1600;
export const HK_PHOTO_QUALITY = 0.82;
/** Video quay trên trang: độ phân giải mong muốn và bitrate (≈ 4,5 MB cho 30 giây) */
export const HK_VIDEO_BITRATE = 1_200_000;
export const HK_VIDEO_RETENTION_DEFAULT_DAYS = 30;
export const HK_VIDEO_RETENTION_MIN_DAYS = 7;
export const HK_VIDEO_RETENTION_MAX_DAYS = 365;
/** Ảnh, video tải lên phải được dùng trong vòng (giờ), quá hạn thì phải chụp lại */
export const HK_MEDIA_ATTACH_HOURS = 12;

/**
 * Bắt buộc kiểm tra trước khi dọn: chỉ khi cơ sở chọn REQUIRED và phòng vừa có khách trả hôm nay (turnover).
 * Phòng khách ở tiếp không bắt buộc (tránh quay đồ đạc của khách đang ở).
 */
export function precleanRequired(mode: HkPrecleanMode, room: { turnover: boolean; checkedToday: boolean }): boolean {
  return mode === 'REQUIRED' && room.turnover && !room.checkedToday;
}

/**
 * Video đến hạn tự xoá chưa: quá số ngày giữ, và không gắn với lỗi phòng còn đang sửa.
 * Ảnh không tự xoá (dung lượng nhỏ, đã có lượt nén ảnh cũ).
 */
export function videoPurgeDue(v: { createdAt: Date; mime: string; openDefect: boolean }, retentionDays: number, now = new Date()): boolean {
  if (!v.mime.startsWith('video/') || v.openDefect) return false;
  const days = Math.min(HK_VIDEO_RETENTION_MAX_DAYS, Math.max(HK_VIDEO_RETENTION_MIN_DAYS, Math.round(retentionDays) || HK_VIDEO_RETENTION_DEFAULT_DAYS));
  return now.getTime() - v.createdAt.getTime() >= days * 86_400_000;
}

/** Tiêu đề phiếu kỹ thuật cho lỗi phòng: "Phòng 203 · Nước, bồn cầu, vòi sen: vòi sen rỉ nước" */
export function defectWorkOrderTitle(roomNumber: string, category: RoomDefectCategory, note: string): string {
  const n = note.trim().replace(/\s+/g, ' ');
  return `Phòng ${roomNumber} · ${ROOM_DEFECT_CATEGORY_LABEL[category]}: ${n}`.slice(0, 200);
}
