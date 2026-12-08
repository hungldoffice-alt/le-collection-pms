/** Biến dùng trong mẫu tin. ZNS/WhatsApp: mẫu đăng ký với Zalo/Meta phải đặt tham số đúng các tên này. */
export const TEMPLATE_VARS = ['guest_name', 'property_name', 'reservation_code', 'check_in', 'check_out', 'nights', 'room_type', 'hotline', 'survey_url'] as const;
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

/** Số quốc tế E.164 (không dấu +) cho WhatsApp; cần có mã nước (bắt đầu bằng + hoặc 00) */
export function e164(phone?: string | null): string | null {
  const raw = (phone ?? '').trim();
  const d = raw.replace(/[^\d+]/g, '');
  const n = d.startsWith('+') ? d.slice(1) : d.startsWith('00') ? d.slice(2) : null;
  if (n && /^[1-9]\d{7,14}$/.test(n)) return n;
  const vn = vnMobile(raw);
  return vn;
}

export const isEmail = (e?: string | null) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export function mask(recipient: string | null, channel: string) {
  if (!recipient) return null;
  if (channel === 'EMAIL') return recipient.replace(/^(.{2}).*(@.*)$/, '$1***$2');
  return recipient.replace(/^(\d{4})\d+(\d{3})$/, '$1****$2');
}
