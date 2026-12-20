'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { LOCALES, LOCALE_LABEL, LOCALE_NAME, type Locale } from '@/lib/locales';
import { t } from '@/lib/i18n';

/** Đầu trang nổi: trong suốt trên ảnh, chuyển nền kem khi cuộn. Điện thoại: chọn ngôn ngữ nằm trong menu. */
export function Header({ locale, bookHref }: { locale: Locale; bookHref: string }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const path = usePathname() || `/${locale}`;
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 60);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const swap = (l: Locale) => path.replace(/^\/(vi|en|ko|zh)(?=\/|$)/, `/${l}`);
  const nav = [
    { href: `/${locale}#properties`, k: 'nav_properties' as const },
    { href: `/${locale}#direct-perks`, k: 'nav_perks' as const },
    { href: `/${locale}/le-harmony`, k: 'nav_spa' as const },
    { href: `/${locale}/ve-chung-toi`, k: 'nav_about' as const },
    { href: `/${locale}/lien-he`, k: 'nav_contact' as const },
  ];
  const solid = scrolled || open;
  return (
    <header
      id="main-header"
      className={`fixed left-3 right-3 top-3 z-40 overflow-hidden rounded-2xl border backdrop-blur-md transition-all duration-300 sm:left-4 sm:right-4 sm:top-4 ${
        open ? 'border-tealBrand/15 bg-creamBg/95 text-tealBrand shadow-sm'
        // Cuộn xuống: lớp kính mờ (Liquid Glass) — nền kem 80% + nhoè + tăng bão hoà, chữ teal vẫn đạt AA
        : scrolled ? 'border-white/60 bg-creamBg/80 text-tealBrand shadow-sm backdrop-blur-xl backdrop-saturate-150'
        : 'border-white/15 bg-tealBrand/85 text-white'
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 xl:px-5">
        <div className="flex h-20 items-center justify-between gap-4 xl:gap-5">
          <Link href={`/${locale}`} className="flex shrink-0 items-center gap-3">
            <img src="/brand/lc-mark.svg" alt="" className="logo-mark h-10 w-auto shrink-0 sm:h-11" />
            <span className="flex flex-col">
              <span className="font-serif text-xl font-bold uppercase leading-none tracking-widest sm:text-2xl">Le Collection</span>
              <span className="mt-1 text-xs uppercase tracking-[0.25em]">Phú Quốc · Vietnam</span>
            </span>
          </Link>
          <nav aria-label={t(locale, 'menu')} className="hidden flex-1 items-center justify-evenly gap-5 whitespace-nowrap text-[13px] font-bold xl:flex 2xl:gap-8 2xl:text-sm">
            {nav.map((n) => (
              <Link key={n.k} href={n.href} className={`transition-colors ${solid ? 'hover:text-bisque' : 'hover:text-bisqueLight'}`}>{t(locale, n.k)}</Link>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-3 sm:gap-4">
            <div className="hidden flex-nowrap items-center whitespace-nowrap rounded-md border border-current/30 p-0.5 text-xs font-semibold sm:flex" role="group" aria-label="Language / Ngôn ngữ">
              {LOCALES.map((l) => (
                <Link key={l} href={swap(l)} hrefLang={l} lang={l} aria-label={`${LOCALE_LABEL[l]} – ${LOCALE_NAME[l]}`} aria-current={l === locale ? 'true' : undefined} className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded px-2 transition-all ${l === locale ? (solid ? 'bg-tealBrand text-creamBg' : 'bg-white text-tealBrand') : 'hover:underline'}`}>
                  {LOCALE_LABEL[l]}
                </Link>
              ))}
            </div>
            <a href={bookHref} className="hidden min-h-11 items-center gap-2 rounded-[6px] border border-white/15 bg-tealBrand px-5 py-2.5 text-sm font-semibold text-creamBg shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-bisque hover:shadow-lg sm:inline-flex">
              {t(locale, 'btn_book_now')}
            </a>
            <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-current/25 xl:hidden" aria-label={t(locale, 'menu')} aria-expanded={open}>
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </div>
      {open && (
        <div className="space-y-4 border-b border-tealBrand/15 bg-creamBg px-6 py-5 text-ink shadow-xl xl:hidden">
          <div className="grid grid-cols-4 gap-2 border-b border-ink/10 pb-3 text-sm font-semibold sm:hidden">
            {LOCALES.map((l) => (
              <Link key={l} href={swap(l)} hrefLang={l} lang={l} aria-label={`${LOCALE_LABEL[l]} – ${LOCALE_NAME[l]}`} aria-current={l === locale ? 'true' : undefined} className={`flex h-11 items-center justify-center rounded-lg border ${l === locale ? 'border-tealBrand bg-tealBrand text-creamBg' : 'border-tealBrand/20 text-ink'}`}>
                {LOCALE_LABEL[l]}
              </Link>
            ))}
          </div>
          {nav.map((n) => (
            <Link key={n.k} href={n.href} onClick={() => setOpen(false)} className="block border-b border-ink/10 py-3 font-bold last:border-0">{t(locale, n.k)}</Link>
          ))}
        </div>
      )}
    </header>
  );
}
