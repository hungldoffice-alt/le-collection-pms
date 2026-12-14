import type { Locale } from './locales';

/** Tiền VND theo quy chuẩn: 1.250.000 ₫ (Việt) / 1,250,000 VND (ngôn ngữ khác). */
export function formatVnd(amount: number, locale: Locale): string {
  if (locale === 'vi') return `${amount.toLocaleString('vi-VN')} ₫`;
  return `${amount.toLocaleString('en-US')} VND`;
}

/** Đường dẫn đặt phòng trên PMS (trang /book công khai). */
export function bookingUrl(opts: { property?: string; locale: Locale; source?: string } ) {
  const base = (process.env.NEXT_PUBLIC_PMS_URL || '').replace(/\/$/, '');
  const q = new URLSearchParams({ utm_source: 'website', utm_medium: opts.source ?? 'site', lang: opts.locale });
  if (opts.property) q.set('property', opts.property);
  return `${base}/book?${q.toString()}`;
}

/** Ngày theo quy chuẩn: 11/12/2026 (Việt) / 11 Dec 2026 (Anh) / định dạng địa phương (Hàn, Trung). */
export function formatDate(iso: string, locale: Locale): string {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return iso;
  if (locale === 'vi') return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  const tag = locale === 'en' ? 'en-GB' : locale === 'ko' ? 'ko-KR' : 'zh-CN';
  return new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
}
