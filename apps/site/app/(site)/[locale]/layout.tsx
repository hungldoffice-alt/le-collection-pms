import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { HTML_LANG, LOCALES, isLocale, type Locale } from '@/lib/locales';
import { t } from '@/lib/i18n';
import { emptyListSlugs, getProperties } from '@/lib/data';
import { bookingUrl, formatVnd } from '@/lib/format';
import { Header } from '@/components/header';
import { Footer, MobileBar } from '@/components/sections';
import { Support } from '@/components/support';
import { FontLinks, cjkVars } from '@/components/font-links';
import '../globals.css';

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
  const [properties, hide] = await Promise.all([getProperties(locale), emptyListSlugs(locale)]);
  const minNight = Math.min(...properties.filter((p) => p.priceUnit === 'night' && p.priceFrom > 0).map((p) => p.priceFrom));
  const book = bookingUrl({ locale, source: 'header' });
  return (
    <html lang={HTML_LANG[locale]} style={cjkVars(locale)}>
      <head>
        <FontLinks locale={locale} />
      </head>
      <body className="bg-creamBg pb-16 font-sans text-ink antialiased selection:bg-tealBrand selection:text-creamBg md:pb-0">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">{t(locale, 'skip')}</a>
        <Header locale={locale} bookHref={book} />
        <main id="main">{children}</main>
        <Footer locale={locale} properties={properties} hide={hide} />
        <MobileBar locale={locale} bookHref={bookingUrl({ locale, source: 'mobile-bar' })} priceText={formatVnd(Number.isFinite(minNight) ? minNight : 0, locale)} />
        <Support locale={locale} />
      </body>
    </html>
  );
}
