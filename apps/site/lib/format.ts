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
