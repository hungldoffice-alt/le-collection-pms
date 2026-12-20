import type { Locale } from '@/lib/locales';

const CJK: Record<Locale, string> = {
  vi: '', en: '',
  ko: '&family=Noto+Sans+KR:wght@400;500;600;700',
  zh: '&family=Noto+Sans+SC:wght@400;500;600;700',
};

/** Phông chữ theo ngôn ngữ: chỉ Montserrat cho chữ Latin (quy chuẩn thương hiệu 2.0), Noto Sans cho Hàn và Trung. */
export function FontLinks({ locale }: { locale: Locale }) {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700${CJK[locale]}&display=swap`} />
    </>
  );
}

export const cjkVars = (locale: Locale): React.CSSProperties =>
  (locale === 'ko'
    ? { '--font-cjk-sans': "'Noto Sans KR'" }
    : locale === 'zh' ? { '--font-cjk-sans': "'Noto Sans SC'" } : {}) as React.CSSProperties;
