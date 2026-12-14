import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { HTML_LANG, LOCALES, isLocale, type Locale } from '@/lib/locales';
import { t } from '@/lib/i18n';
import { getProperties } from '@/lib/data';
import { bookingUrl, formatVnd } from '@/lib/format';
import { Header } from '@/components/header';
import { Footer, MobileBar } from '@/components/sections';
import { Support } from '@/components/support';
import '../globals.css';

const FONTS: Record<Locale, string> = {
  vi: '', en: '',
  ko: '&family=Noto+Sans+KR:wght@400;500;600;700&family=Noto+Serif+KR:wght@400;500;600',
  zh: '&family=Noto+Sans+SC:wght@400;500;600;700&family=Noto+Serif+SC:wght@400;500;600',
};

export const viewport: Viewport = { themeColor: '#134E4A', width: 'device-width', initialScale: 1 };
export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const l = isLocale(locale) ? locale : 'vi';
  return {
    metadataBase: new URL(process.env.SITE_URL || 'https://lecollection.vn'),
    title: { default: `Le Collection · ${t(l, 'hero_title').replace(/<br[^>]*>/g, '')}`, template: '%s · Le Collection' },
    description: t(l, 'hero_subtitle'),
    icons: { icon: '/brand/lc-favicon.svg' },
    manifest: '/manifest.webmanifest',
    alternates: { languages: Object.fromEntries(LOCALES.map((x) => [HTML_LANG[x], `/${x}`])) },
    openGraph: { siteName: 'Le Collection', locale: l, type: 'website' },
  };
}

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const properties = await getProperties(locale);
  const minNight = Math.min(...properties.filter((p) => p.priceUnit === 'night' && p.priceFrom > 0).map((p) => p.priceFrom));
  const book = bookingUrl({ locale, source: 'header' });
  const cjkVars = locale === 'ko'
    ? { '--font-cjk-sans': "'Noto Sans KR'", '--font-cjk-serif': "'Noto Serif KR'" }
    : locale === 'zh' ? { '--font-cjk-sans': "'Noto Sans SC'", '--font-cjk-serif': "'Noto Serif SC'" } : {};
  return (
    <html lang={HTML_LANG[locale]} style={cjkVars as React.CSSProperties}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Montserrat:wght@400;500;600;700&family=Noto+Serif+Display:ital,wght@0,400;0,500;1,400;1,500${FONTS[locale]}&display=swap`} />
      </head>
      <body className="bg-creamBg pb-16 font-sans text-ink antialiased selection:bg-tealBrand selection:text-creamBg md:pb-0">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">{t(locale, 'skip')}</a>
        <Header locale={locale} bookHref={book} />
        <main id="main">{children}</main>
        <Footer locale={locale} properties={properties} />
        <MobileBar locale={locale} bookHref={bookingUrl({ locale, source: 'mobile-bar' })} priceText={formatVnd(Number.isFinite(minNight) ? minNight : 0, locale)} />
        <Support locale={locale} />
      </body>
    </html>
  );
}
