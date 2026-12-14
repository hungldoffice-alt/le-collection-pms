import type { Locale } from '@/lib/locales';

const CJK: Record<Locale, string> = {
  vi: '', en: '',
  ko: '&family=Noto+Sans+KR:wght@400;500;600;700&family=Noto+Serif+KR:wght@400;500;600',
  zh: '&family=Noto+Sans+SC:wght@400;500;600;700&family=Noto+Serif+SC:wght@400;500;600',
};

/** Phông chữ theo ngôn ngữ (Montserrat cho chữ Latin, Noto cho Hàn và Trung). */
export function FontLinks({ locale }: { locale: Locale }) {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Montserrat:wght@400;500;600;700&family=Noto+Serif+Display:ital,wght@0,400;0,500;1,400;1,500${CJK[locale]}&display=swap`} />
    </>
  );
}

export const cjkVars = (locale: Locale): React.CSSProperties =>
  (locale === 'ko'
    ? { '--font-cjk-sans': "'Noto Sans KR'", '--font-cjk-serif': "'Noto Serif KR'" }
    : locale === 'zh' ? { '--font-cjk-sans': "'Noto Sans SC'", '--font-cjk-serif': "'Noto Serif SC'" } : {}) as React.CSSProperties;
