import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { HTML_LANG, LOCALES, isLocale } from '@/lib/locales';
import { FontLinks, cjkVars } from '@/components/font-links';
import { SwRegister } from '@/components/sw-register';
import '../../../(site)/globals.css';

export const viewport: Viewport = { themeColor: '#134E4A', width: 'device-width', initialScale: 1, viewportFit: 'cover' };
export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));
export const metadata: Metadata = {
  title: 'Le Collection',
  manifest: '/app.webmanifest',
  icons: { icon: '/brand/lc-favicon.svg', apple: '/brand/lc-app-icon.png' },
  appleWebApp: { capable: true, title: 'Le Collection', statusBarStyle: 'default' },
  robots: { index: false },
};

/** App khách (PWA): khung riêng, không đầu trang và chân trang của website. */
export default async function GuestAppLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={HTML_LANG[locale]} style={cjkVars(locale)}>
      <head><FontLinks locale={locale} /></head>
      <body className="bg-creamBg font-sans text-ink antialiased">
        {children}
        <SwRegister />
      </body>
    </html>
  );
}
