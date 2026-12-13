/**
 * Rà giao diện 8 phân hệ (13/12/2026): các quy tắc nhỏ dùng chung cho thanh trên cùng, trang tổng quan,
 * sơ đồ phòng, chuông thông báo và bước nhận phòng. Không phụ thuộc cơ sở dữ liệu.
 */

const VN_OFFSET_MS = 7 * 3600_000;

/** Ngày lịch theo giờ Việt Nam (yyyy-mm-dd) */
export function vnToday(now: Date = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Giờ hiện tại theo giờ Việt Nam (0–23) */
export function vnHour(now: Date = new Date()): number {
  return new Date(now.getTime() + VN_OFFSET_MS).getUTCHours();
}

/** Trước giờ này buổi sáng, ngày kinh doanh còn là hôm qua là bình thường (Kiểm toán đêm chạy sau nửa đêm) */
export const NA_GRACE_HOUR = 6;

const dayNo = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);

/**
 * Số ngày Kiểm toán đêm đang trễ: 0 = đúng hạn. Ngày kinh doanh 12/12 lúc 15:00 ngày 13/12 là trễ 1 ngày;
 * lúc 02:00 ngày 13/12 thì chưa trễ (ca đêm chưa chạy xong).
 */
export function nightAuditLagDays(businessDate: string, now: Date = new Date(), graceHour: number = NA_GRACE_HOUR): number {
  const gap = dayNo(vnToday(now)) - dayNo(businessDate);
  if (gap <= 0) return 0;
  return vnHour(now) < graceHour ? gap - 1 : gap;
}

export const ALERT_CATEGORIES = ['URGENT', 'OPS', 'SYSTEM'] as const;
export type AlertCategory = (typeof ALERT_CATEGORIES)[number];
export const ALERT_CATEGORY_LABEL: Record<AlertCategory, string> = { URGENT: 'Khẩn cấp', OPS: 'Vận hành', SYSTEM: 'Hệ thống' };

/** Đếm ngược hạn tiếp nhận yêu cầu khách: "còn 12:05" hoặc "quá 3 phút" */
export function slaCountdown(dueAt: string | Date, now: Date = new Date()): { overdue: boolean; seconds: number; text: string } {
  const seconds = Math.round((new Date(dueAt).getTime() - now.getTime()) / 1000);
  if (seconds >= 0) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return { overdue: false, seconds, text: `còn ${m}:${String(s).padStart(2, '0')}` };
  }
  const late = Math.floor(-seconds / 60);
  return { overdue: true, seconds, text: late < 1 ? 'vừa quá hạn' : late < 60 ? `quá ${late} phút` : `quá ${Math.floor(late / 60)} giờ ${late % 60} phút` };
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** % sử dụng phòng trị liệu trong ngày: phút đã đặt (gồm thời gian dọn) / (số phòng × giờ mở cửa) */
export function spaUtilizationPct(bookedMinutes: number, rooms: number, open: string, close: string): number {
  const cap = rooms * Math.max(0, minutesOf(close) - minutesOf(open));
  if (cap <= 0) return 0;
  return Math.min(100, Math.round((bookedMinutes * 1000) / cap) / 10);
}

/** Nhãn cơ sở đứng trước kết quả tìm nhanh (Ctrl K) */
export const PROPERTY_SEARCH_TAG: Record<string, string> = {
  LE_BOUTIQUE: 'Le Boutique',
  LE_GARDEN: 'Le Garden',
  LE_JARDIN: 'Villa Jardin',
  LE_LODGE: 'Le Lodge',
  LE_HARMONY: 'Le Harmony',
};

/** Tổng hợp theo từng mức thuế suất (bảng tổng hợp trên hoá đơn điện tử theo NĐ 70/2025), mức cao trước */
export function vatByRate(lines: { vatBp: number; net: string | bigint; vat: string | bigint }[]): { vatBp: number; net: bigint; vat: bigint }[] {
  const m = new Map<number, { vatBp: number; net: bigint; vat: bigint }>();
  for (const l of lines) {
    const cur = m.get(l.vatBp) ?? { vatBp: l.vatBp, net: 0n, vat: 0n };
    cur.net += BigInt(l.net);
    cur.vat += BigInt(l.vat);
    m.set(l.vatBp, cur);
  }
  return [...m.values()].sort((a, b) => b.vatBp - a.vatBp);
}

/** Cờ trên ô phòng ở sơ đồ phòng */
export const ROOM_FLAGS = ['VIP', 'BALANCE', 'RESIDENCE'] as const;
export type RoomFlag = (typeof ROOM_FLAGS)[number];
export const ROOM_FLAG_LABEL: Record<RoomFlag, string> = { VIP: 'VIP', BALANCE: 'Còn nợ', RESIDENCE: 'Thiếu khai báo' };

/** Kiểm giấy tờ khi nhận phòng: off = không kiểm, warn = cho nhận nhưng ghi nhật ký (mặc định), on = chặn, quản lý ca ghi lý do để cho nhận */
export type CheckinIdGuard = 'off' | 'warn' | 'on';
export function checkinIdGuard(raw?: string | null): CheckinIdGuard {
  const v = (raw ?? '').trim().toLowerCase();
  return v === 'off' || v === 'on' ? v : 'warn';
}

/**
 * Người chưa có số giấy tờ: khách chính và người ở cùng đã khai. Chưa khai người ở thì xét hồ sơ khách chính.
 * Trả tên người còn thiếu theo thứ tự khai.
 */
export function missingIdNames(primary: { fullName: string; idNumber: string | null }, occupants: { fullName: string; idNumber: string | null; leftAt?: Date | string | null }[]): string[] {
  const here = occupants.filter((o) => !o.leftAt);
  if (!here.length) return primary.idNumber?.trim() ? [] : [primary.fullName];
  return here.filter((o) => !o.idNumber?.trim()).map((o) => o.fullName);
}
