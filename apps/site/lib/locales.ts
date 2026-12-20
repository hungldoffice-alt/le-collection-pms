/** Ngôn ngữ website (chốt 15/12/2026): Việt, Anh, Hàn, Trung giản thể. */
export const LOCALES = ['vi', 'en', 'ko', 'zh'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'vi';
export const isLocale = (v: string): v is Locale => (LOCALES as readonly string[]).includes(v);
export const LOCALE_LABEL: Record<Locale, string> = { vi: 'VI', en: 'EN', ko: '한국어', zh: '中文' };
export const HTML_LANG: Record<Locale, string> = { vi: 'vi', en: 'en', ko: 'ko', zh: 'zh-Hans' };
