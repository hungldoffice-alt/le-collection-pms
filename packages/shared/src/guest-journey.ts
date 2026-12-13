import { addDays, type IsoDate } from './business-date';

/**
 * Phase 165–168: hành trình khách trực tiếp.
 * - 165: hộp thư khách hợp nhất (Zalo OA, WhatsApp, chat trên web) gắn với hồ sơ khách và phòng trống.
 * - 166: giữ phòng 15 phút kèm mã VietQR đặt cọc; hết giờ chưa nhận tiền thì tự nhả phòng.
 * - 167: liên kết nhận phòng trước 48 giờ: khách tự khai giấy tờ (điền sẵn khai báo lưu trú), giờ đến, xe đón, spa.
 * - 168: mã mời quay lại 90 / 180 ngày sau lần ở gần nhất, chỉ dùng cho đặt trực tiếp; đo tỉ lệ khách cũ quay lại trực tiếp.
 */

// ---------------------------------------------------------------- 165: hộp thư khách

export const CONVO_CHANNELS = ['ZALO', 'WHATSAPP', 'WEBCHAT'] as const;
export type ConvoChannel = (typeof CONVO_CHANNELS)[number];
export const CONVO_CHANNEL_LABEL: Record<ConvoChannel, string> = { ZALO: 'Zalo OA', WHATSAPP: 'WhatsApp', WEBCHAT: 'Chat trên web' };

export const CONVO_STATUSES = ['OPEN', 'WAITING', 'CLOSED'] as const;
export type ConvoStatus = (typeof CONVO_STATUSES)[number];
export const CONVO_STATUS_LABEL: Record<ConvoStatus, string> = { OPEN: 'Chờ trả lời', WAITING: 'Chờ khách', CLOSED: 'Đã xong' };

/**
 * Thời gian được nhắn tự do sau tin cuối của khách (giờ): Zalo OA gửi tin tư vấn trong 48 giờ, WhatsApp trong 24 giờ (ngoài khung giờ
 * phải dùng mẫu tin đã duyệt); chat web giữ 7 ngày.
 */
export const REPLY_WINDOW_HOURS: Record<ConvoChannel, number> = { ZALO: 48, WHATSAPP: 24, WEBCHAT: 24 * 7 };

export function replyWindow(channel: ConvoChannel, lastInboundAt: Date | null, now = new Date()): { open: boolean; closesAt: Date | null } {
  if (!lastInboundAt) return { open: false, closesAt: null };
  const closesAt = new Date(lastInboundAt.getTime() + REPLY_WINDOW_HOURS[channel] * 3_600_000);
  return { open: closesAt.getTime() > now.getTime(), closesAt };
}

/** Bỏ dấu tiếng Việt, viết thường, gọn khoảng trắng */
export function plainText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set(['stop', 'unsubscribe', 'huy', 'huy dang ky', 'dung', 'dung gui', 'dung nhan tin', 'tu choi', 'khong nhan tin', 'opt out', 'optout']);
/** Khách nhắn một từ ngừng nhận tin (STOP, HỦY, DỪNG…): không gửi tin quảng bá (mã mời quay lại) cho khách này nữa */
export const isStopKeyword = (text: string) => STOP_WORDS.has(plainText(text));

// ---------------------------------------------------------------- 166: giữ phòng mềm

export const SOFT_HOLD_STATUSES = ['ACTIVE', 'CONVERTED', 'EXPIRED', 'RELEASED'] as const;
export type SoftHoldStatus = (typeof SOFT_HOLD_STATUSES)[number];
export const SOFT_HOLD_STATUS_LABEL: Record<SoftHoldStatus, string> = { ACTIVE: 'Đang giữ', CONVERTED: 'Đã nhận cọc', EXPIRED: 'Hết giờ, đã nhả', RELEASED: 'Đã nhả tay' };

/** Số phút giữ (mặc định 15, giới hạn 5–60) */
export function softHoldMinutes(raw: string | undefined): number {
  const v = Number(raw ?? 15);
  return Number.isInteger(v) && v >= 5 && v <= 60 ? v : 15;
}

const roundUp = (v: bigint, step: bigint) => ((v + step - 1n) / step) * step;
/**
 * Tiền cọc mặc định: pct = 0 thì bằng tiền đêm đầu; pct 1–100 thì pct% tổng tiền phòng, làm tròn lên 1.000 ₫. Không quá tổng tiền.
 */
export function softHoldDeposit(a: { firstNight: bigint; total: bigint; pct: number }): bigint {
  const pct = Number.isInteger(a.pct) && a.pct >= 0 && a.pct <= 100 ? a.pct : 0;
  const v = pct === 0 ? a.firstNight : roundUp((a.total * BigInt(pct)) / 100n, 1000n);
  return v > a.total ? a.total : v;
}

// ---------------------------------------------------------------- 167: nhận phòng trước

export const ETA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const FLIGHT_RE = /^[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/;

export type PrearrivalState = 'NOT_SENT' | 'SENT' | 'OPENED' | 'SUBMITTED' | 'REVIEWED';
export const PREARRIVAL_STATE_LABEL: Record<PrearrivalState, string> = { NOT_SENT: 'Chưa tạo liên kết', SENT: 'Đã gửi, chưa mở', OPENED: 'Khách đã mở', SUBMITTED: 'Khách đã khai, chờ lễ tân xem', REVIEWED: 'Lễ tân đã xem' };
export function prearrivalState(p: { openedAt: Date | null; submittedAt: Date | null; reviewedAt: Date | null } | null): PrearrivalState {
  if (!p) return 'NOT_SENT';
  if (p.reviewedAt && p.submittedAt && p.reviewedAt >= p.submittedAt) return 'REVIEWED';
  if (p.submittedAt) return 'SUBMITTED';
  if (p.openedAt) return 'OPENED';
  return 'SENT';
}

// ---------------------------------------------------------------- 168: mời khách quay lại

export const WINBACK_WINDOWS = ['D90', 'D180'] as const;
export type WinbackWindow = (typeof WINBACK_WINDOWS)[number];
export const WINBACK_DAYS: Record<WinbackWindow, number> = { D90: 90, D180: 180 };
export const WINBACK_LABEL: Record<WinbackWindow, string> = { D90: 'Sau 90 ngày', D180: 'Sau 180 ngày' };
/** Bỏ lỡ mốc (máy tắt, chưa bật chương trình) vẫn gửi bù trong 7 ngày sau mốc */
export const WINBACK_CATCHUP_DAYS = 7;

export const WINBACK_STATUSES = ['ISSUED', 'REDEEMED', 'EXPIRED', 'VOID'] as const;
export type WinbackStatus = (typeof WINBACK_STATUSES)[number];
export const WINBACK_STATUS_LABEL: Record<WinbackStatus, string> = { ISSUED: 'Đã gửi, chưa dùng', REDEEMED: 'Đã đặt lại', EXPIRED: 'Hết hạn', VOID: 'Đã huỷ' };

/** Mã cá nhân WB + 6 ký tự (bỏ 0, O, 1, I để khách đọc không nhầm) */
export const WINBACK_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const WINBACK_CODE_RE = /^WB[2-9A-HJ-NP-Z]{6}$/;
export const isWinbackCode = (c: string) => WINBACK_CODE_RE.test(c.trim().toUpperCase());

const dayDiff = (a: IsoDate, b: IsoDate) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Mốc mời quay lại của lần trả phòng gần nhất so với hôm nay (null nếu không trúng mốc nào, kể cả khoảng gửi bù) */
export function winbackWindowFor(lastCheckout: IsoDate, today: IsoDate): WinbackWindow | null {
  const d = dayDiff(lastCheckout, today);
  for (const w of WINBACK_WINDOWS) if (d >= WINBACK_DAYS[w] && d < WINBACK_DAYS[w] + WINBACK_CATCHUP_DAYS) return w;
  return null;
}

/** Hạn dùng mã: hôm nay + số ngày hiệu lực (30–365, mặc định 60) */
export function winbackValidUntil(today: IsoDate, validDays: number): IsoDate {
  const d = Number.isInteger(validDays) && validDays >= 30 && validDays <= 365 ? validDays : 60;
  return addDays(today, d);
}

/** Kênh đặt trực tiếp (không trả hoa hồng OTA): mã mời quay lại chỉ dùng được ở các kênh này */
export const DIRECT_CHANNEL_KINDS = ['DIRECT', 'WEB', 'WALK_IN'] as const;
export const isDirectKind = (k: string) => (DIRECT_CHANNEL_KINDS as readonly string[]).includes(k);

/** Hoa hồng tránh được = doanh thu phòng × hoa hồng OTA (điểm cơ bản; 1800 = 18%) */
export const commissionOf = (revenue: bigint, bp: number) => (revenue * BigInt(Math.max(0, Math.round(bp)))) / 10_000n;

/** Tỉ lệ phần trăm có 1 chữ số thập phân, null khi mẫu số 0 */
export const pct1 = (n: number, d: number) => (d > 0 ? Math.round((n * 1000) / d) / 10 : null);
