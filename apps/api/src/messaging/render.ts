/** Biến dùng trong mẫu tin. ZNS/WhatsApp: mẫu đăng ký với Zalo/Meta phải đặt tham số đúng các tên này. */
export const TEMPLATE_VARS = ['guest_name', 'property_name', 'reservation_code', 'check_in', 'check_out', 'nights', 'room_type', 'hotline', 'survey_url', 'checkin_url', 'promo_code', 'promo_expires', 'promo_name'] as const;
export type TemplateVars = Partial<Record<(typeof TEMPLATE_VARS)[number], string>>;

/** Thay {{biến}}; biến không có giá trị thành chuỗi rỗng, chữ ngoài {{}} giữ nguyên. */
export function render(text: string, vars: TemplateVars): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k: string) => (vars as Record<string, string | undefined>)[k] ?? '');
}

/** Số di động Việt Nam → dạng 84xxxxxxxxx cho ZNS; null nếu không phải di động VN */
export function vnMobile(phone?: string | null): string | null {
  const d = (phone ?? '').replace(/[^\d+]/g, '');
  const n = d.startsWith('+84') ? d.slice(3) : d.startsWith('84') && d.length === 11 ? d.slice(2) : d.startsWith('0') ? d.slice(1) : null;
  return n && /^[35789]\d{8}$/.test(n) ? '84' + n : null;
}

/**
 * Phase 42: số điện thoại chuẩn E.164 có dấu + (vd +84901234567). Số VN viết kiểu 0901…, 84901…, +84 901… đều về +84…;
 * số nước ngoài phải có mã nước (+ hoặc 00). Không hợp lệ → null (không gửi).
 */
export function toE164(phone?: string | null): string | null {
  const raw = (phone ?? '').trim();
  const d = raw.replace(/[^\d+]/g, '');
  const vn = vnMobile(raw);
  if (vn) return '+' + vn;
  const n = d.startsWith('+') ? d.slice(1) : d.startsWith('00') ? d.slice(2) : null;
  return n && /^[1-9]\d{7,14}$/.test(n) ? '+' + n : null;
}

/** Số E.164 bỏ dấu + (định dạng API WhatsApp Cloud / Zalo ZNS yêu cầu); lưu và gửi luôn từ toE164 */
export function e164(phone?: string | null): string | null {
  return toE164(phone)?.slice(1) ?? null;
}

/**
 * Phase 42: tin gửi khách chỉ được chứa đường dẫn công khai có mã bảo vệ (khảo sát, trang QR phòng, tra cứu hoá đơn, đặt phòng;
 * Phase 165–167: nhận phòng trước, trang thanh toán cọc, nâng hạng, chat web).
 * Đường dẫn vào màn hình nhân viên (/reservations, /folios, /guests…) bị gỡ khỏi nội dung.
 */
const PUBLIC_PATHS = /^\/(survey|stay|invoice|checkin|pay|upgrade)\/[A-Za-z0-9_-]{8,}|^\/(book|chat)(\/|$|\?)/;
export function stripDeepLinks(text: string, publicBase = process.env.PUBLIC_WEB_URL ?? process.env.WEB_ORIGIN?.split(',')[0] ?? ''): string {
  return text.replace(/https?:\/\/[^\s<>"')]+/g, (url) => {
    try {
      const u = new URL(url);
      const base = publicBase ? new URL(publicBase) : null;
      if (base && u.host === base.host && !PUBLIC_PATHS.test(u.pathname)) return '[liên kết nội bộ đã gỡ]';
      return url;
    } catch {
      return url;
    }
  });
}

export const isEmail = (e?: string | null) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export function mask(recipient: string | null, channel: string) {
  if (!recipient) return null;
  if (channel === 'EMAIL') return recipient.replace(/^(.{2}).*(@.*)$/, '$1***$2');
  return recipient.replace(/^(\d{4})\d+(\d{3})$/, '$1****$2');
}
