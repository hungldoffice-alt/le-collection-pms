import Link from 'next/link';
import { BadgeCheck, KeyRound, QrCode, Sparkles, Phone, Mail, MapPin, ShieldCheck } from 'lucide-react';
import type { Locale } from '@/lib/locales';
import { t } from '@/lib/i18n';
import { COMPANY } from '@/lib/content';
import type { PropertyView } from '@/lib/data';
import { findPage } from '@/lib/pages';

const MORE_LINKS = ['ve-chung-toi', 'uu-dai', 'le-circle', 'phieu-qua', 'cam-nang', 'diem-den', 'su-kien', 'doi-tac', 'bao-chi', 'tuyen-dung', 'lien-he'];

/** Khối "đặc quyền đặt trực tiếp": chỉ ghi quyền lợi có thật (đã kiểm 15/12/2026). */
export function Perks({ locale }: { locale: Locale }) {
  const items = [
    { I: BadgeCheck, k: 1 as const, tone: 'teal' },
    { I: QrCode, k: 2 as const, tone: 'bisque' },
    { I: Sparkles, k: 3 as const, tone: 'teal' },
    { I: KeyRound, k: 4 as const, tone: 'bisque' },
  ];
  return (
    <section id="direct-perks" className="mx-auto max-w-7xl scroll-mt-28 px-4 py-10 sm:px-6 lg:px-8">
      <div className="relative overflow-hidden rounded-2xl border border-bisque bg-creamBg p-6 shadow-sm sm:p-10">
        <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-bisque/10" />
        <div className="relative z-10 flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
          <div className="lg:max-w-sm">
            <span className="mb-2 inline-block text-xs font-bold uppercase tracking-widest text-bisque">{t(locale, 'perks_eyebrow')}</span>
            <h2 className="mb-3 font-serif text-2xl font-semibold leading-snug text-tealBrand sm:text-3xl">{t(locale, 'perks_title')}</h2>
            <p className="text-xs leading-relaxed text-ink/75 sm:text-sm">{t(locale, 'perks_desc')}</p>
          </div>
          <div className="grid flex-1 grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {items.map(({ I, k, tone }) => (
              <div key={k} className="rounded-xl border border-tealBrand/10 bg-white p-4">
                <div className={`mb-3 flex h-10 w-10 items-center justify-center rounded-lg ${tone === 'teal' ? 'bg-tealBrand/10 text-tealBrand' : 'bg-bisque/15 text-bisque'}`}><I className="h-5 w-5" /></div>
                <h3 className="mb-1 text-sm font-bold text-ink">{t(locale, `perk_${k}_t`)}</h3>
                <p className="text-xs leading-relaxed text-ink/70">{t(locale, `perk_${k}_d`)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function SpaBlock({ locale }: { locale: Locale }) {
  return (
    <section id="wellness" className="mx-auto max-w-7xl scroll-mt-28 px-4 py-12 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <div className="relative aspect-[16/10] overflow-hidden rounded-2xl shadow-xl">
            <img src="/img/o-villa-dining.jpg" alt="" loading="lazy" className="h-full w-full object-cover" />
            <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between rounded-xl border border-tealBrand/10 bg-white/95 p-4 backdrop-blur-md">
              <div>
                <p className="text-xs font-bold uppercase text-bisque">Le Harmony Spa & Wellness</p>
                <p className="text-sm font-semibold text-tealBrand">L&apos;Accord · 90&apos;</p>
              </div>
              <Link href={`/${locale}/le-harmony`} className="rounded-lg bg-tealBrand px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-bisque">{t(locale, 'spa_book')}</Link>
            </div>
          </div>
        </div>
        <div className="space-y-5 lg:col-span-6">
          <span className="text-xs font-bold uppercase tracking-[0.2em] text-bisque">{t(locale, 'spa_eyebrow')}</span>
          <h2 className="font-serif text-3xl font-semibold leading-tight text-tealBrand sm:text-4xl">{t(locale, 'spa_title')}</h2>
          <p className="text-sm leading-relaxed text-ink/80 sm:text-base">{t(locale, 'spa_body')}</p>
          <div className="grid grid-cols-3 gap-4 border-t border-tealBrand/15 pt-2">
            <div><p className="font-serif text-2xl font-bold text-tealBrand sm:text-3xl">3</p><p className="mt-1 text-xs text-ink/70">{t(locale, 'spa_stat_1')}</p></div>
            <div><p className="font-serif text-2xl font-bold text-tealBrand sm:text-3xl">5</p><p className="mt-1 text-xs text-ink/70">{t(locale, 'spa_stat_2')}</p></div>
            <div><p className="font-serif text-2xl font-bold text-bisque sm:text-3xl">-20%</p><p className="mt-1 text-xs text-ink/70">{t(locale, 'spa_stat_3')}</p></div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Đánh giá: chỉ có ô chờ cho tới khi có đánh giá thật được khách đồng ý đăng. */
export function Reviews({ locale }: { locale: Locale }) {
  const sources = ['Google', 'Booking.com', 'lecollection.vn'];
  return (
    <section id="reviews" className="mx-auto max-w-7xl scroll-mt-28 px-4 pb-16 sm:px-6 lg:px-8">
      <div className="border-t border-tealBrand/15 pt-8">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-tealBrand sm:text-3xl">{t(locale, 'rev_title')}</h2>
            <p className="mt-1 text-xs text-ink/70 sm:text-sm">{t(locale, 'rev_sub')}</p>
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-tealBrand/30 bg-white px-4 py-2.5">
            <div className="text-2xl font-bold text-tealBrand/40">–<span className="text-sm font-normal text-ink/70">/5</span></div>
            <span className="text-xs font-medium text-ink/70">{t(locale, 'rev_score_note')}</span>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {sources.map((s) => (
            <div key={s} className="flex flex-col justify-between rounded-xl border border-dashed border-tealBrand/25 bg-white p-6">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm text-ink/30">★★★★★</span>
                <span className="rounded bg-tealBrand/10 px-2.5 py-0.5 text-xs font-semibold text-tealBrand">{s}</span>
              </div>
              <p className="mb-4 text-xs italic leading-relaxed text-ink/70 sm:text-sm">{t(locale, 'rev_placeholder')}</p>
              <div className="flex items-center gap-3 border-t border-slate-100 pt-3">
                <div className="h-9 w-9 rounded-full bg-creamDark" />
                <div className="h-2.5 w-24 rounded bg-creamDark" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function PayBadges() {
  const box = 'h-8 rounded-md bg-white shadow-sm inline-flex items-center justify-center';
  return (
    <div className="grid max-w-[240px] grid-cols-2 gap-2">
      <span className={`${box} text-[12px] font-extrabold tracking-tight`}><span style={{ color: '#C8102E' }}>Viet</span><span style={{ color: '#005BAA' }}>QR</span></span>
      <span className={`${box} text-[13px] font-extrabold italic tracking-wide`} style={{ color: '#1A1F71' }}>VISA</span>
      <span className={`${box} gap-1.5 text-xs font-semibold`} style={{ color: '#231F20' }}>
        <span className="relative inline-flex h-4 w-6"><span className="absolute left-0 h-4 w-4 rounded-full" style={{ background: '#EB001B' }} /><span className="absolute right-0 h-4 w-4 rounded-full" style={{ background: '#F79E1B', mixBlendMode: 'multiply' }} /></span>Mastercard
      </span>
      <span className={`${box} gap-0.5 text-xs font-extrabold text-white`}>
        <span className="rounded-sm px-1" style={{ background: '#0E4C96' }}>J</span><span className="rounded-sm px-1" style={{ background: '#E21836' }}>C</span><span className="rounded-sm px-1" style={{ background: '#007B40' }}>B</span>
      </span>
    </div>
  );
}

export function ZaloWhatsApp({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const s = size === 'sm' ? 'h-7 min-w-7 px-2 text-xs' : 'h-11 min-w-11 px-2 text-xs';
  return (
    <>
      <a href={COMPANY.zalo} target="_blank" rel="noopener" aria-label="Zalo" className={`${s} inline-flex items-center justify-center rounded-lg bg-blue-600 font-bold text-white transition-colors hover:bg-bisque`}>Zalo</a>
      <a href={COMPANY.whatsapp} target="_blank" rel="noopener" aria-label="WhatsApp" title="WhatsApp" className={`${s} inline-flex items-center justify-center rounded-lg bg-emerald-600 font-bold text-white transition-colors hover:bg-bisque`}>
        <svg viewBox="0 0 24 24" className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 20.5l1.3-4.2A8.6 8.6 0 1 1 8 19.3z" /><path d="M9.2 8.3c.3-.6.6-.6.9-.6h.5c.2 0 .4.1.5.4l.6 1.5c.1.2 0 .4-.1.6l-.5.6c.5 1 1.3 1.8 2.3 2.3l.6-.5c.2-.1.4-.2.6-.1l1.5.6c.3.1.4.3.4.5v.5c0 .3 0 .6-.6.9-.6.3-1.6.4-3.2-.4a8 8 0 0 1-3.4-3.4c-.8-1.6-.7-2.6-.4-3.1z" fill="currentColor" stroke="none" /></svg>
      </a>
    </>
  );
}

export function Footer({ locale, properties, hide = [] }: { locale: Locale; properties: PropertyView[]; hide?: string[] }) {
  return (
    <footer id="footer-contact" className="border-t border-white/10 bg-tealBrand pb-24 pt-16 text-creamBg md:pb-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 border-b border-white/15 pb-12 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <img src="/brand/lc-mark.svg" alt="" className="logo-mark h-9 w-auto shrink-0" />
              <span className="font-serif text-xl font-bold uppercase tracking-widest">Le Collection</span>
            </div>
            <p className="text-xs leading-relaxed text-creamBg/80"><strong>{COMPANY.name}</strong> · MST {COMPANY.taxCode}<br />{COMPANY.tagline[locale]}</p>
            <p className="text-xs text-creamBg/70">{t(locale, 'footer_office')}: {COMPANY.office[locale]}</p>
            <div className="inline-flex items-center gap-2.5 rounded-lg bg-white px-3 py-2 text-tealBrand">
              <ShieldCheck className="h-5 w-5 shrink-0 text-bisqueLight" />
              <span className="leading-tight"><span className="block text-xs font-semibold uppercase tracking-wider text-ink/70">Đã thông báo</span><span className="block text-xs font-bold">Bộ Công Thương</span></span>
            </div>
          </div>
          <div>
            <h3 className="mb-4 text-xs font-bold uppercase tracking-widest text-bisqueLight">{t(locale, 'footer_properties')}</h3>
            <ul className="space-y-1 text-sm text-creamBg/85">
              {properties.map((p) => (
                <li key={p.slug}><Link href={`/${locale}/${p.slug}`} className="inline-flex min-h-10 items-center transition-colors hover:text-bisqueLight">• {p.name}</Link></li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-4 text-xs font-bold uppercase tracking-widest text-bisqueLight">{t(locale, 'footer_policy')}</h3>
            <ul className="mb-5 space-y-1 text-sm text-creamBg/85">
              <li><Link href={`/${locale}/quyen-loi-dat-truc-tiep`} className="inline-flex min-h-10 items-center hover:text-bisqueLight">{t(locale, 'policy_price')}</Link></li>
              <li><Link href={`/${locale}/chinh-sach-dat-phong`} className="inline-flex min-h-10 items-center hover:text-bisqueLight">{t(locale, 'policy_cancel')}</Link></li>
              <li><Link href={`/${locale}/hoi-dap`} className="inline-flex min-h-10 items-center hover:text-bisqueLight">{t(locale, 'policy_checkin')}</Link></li>
              <li><Link href={`/${locale}/bao-mat-du-lieu`} className="inline-flex min-h-10 items-center hover:text-bisqueLight">{t(locale, 'policy_privacy')}</Link></li>
            </ul>
            <p className="mb-2 text-xs uppercase tracking-wider text-creamBg/80">{t(locale, 'footer_pay')}</p>
            <PayBadges />
          </div>
          <div>
            <h3 className="mb-4 text-xs font-bold uppercase tracking-widest text-bisqueLight">{t(locale, 'footer_contact')}</h3>
            <div className="space-y-1 text-sm">
              <a href={`tel:${COMPANY.phoneTel}`} className="flex min-h-10 items-center gap-2.5 hover:text-bisqueLight"><Phone className="h-4 w-4 text-bisqueLight" /><span className="text-sm font-bold">{COMPANY.phone}</span></a>
              <a href={`mailto:${COMPANY.email}`} className="flex min-h-10 items-center gap-2.5 text-creamBg/85 hover:text-bisqueLight"><Mail className="h-4 w-4 text-bisqueLight" />{COMPANY.email}</a>
              <Link href={`/${locale}/di-chuyen`} className="flex min-h-10 items-center gap-2.5 text-creamBg/85 hover:text-bisqueLight"><MapPin className="h-4 w-4 text-bisqueLight" />{t(locale, 'nav_destinations')}</Link>
              <div className="flex min-h-10 items-center gap-2.5 pt-3"><ZaloWhatsApp /></div>
            </div>
          </div>
        </div>
        <nav aria-label="Le Collection" className="flex flex-wrap gap-x-5 gap-y-1 border-b border-white/15 py-5 text-sm text-creamBg/80">
          {MORE_LINKS.filter((slug) => !hide.includes(slug)).map((slug) => <Link key={slug} href={`/${locale}/${slug}`} className="inline-flex min-h-10 items-center hover:text-bisqueLight">{findPage(slug)!.title[locale]}</Link>)}
        </nav>
        <div className="flex flex-col items-center justify-between gap-3 pt-6 text-xs text-creamBg/65 sm:flex-row">
          <p>© {new Date().getFullYear()} Le Collection (lecollection.vn). {t(locale, 'footer_rights')}</p>
          <p className="flex items-center gap-1.5">{t(locale, 'footer_support')}: <a href={`tel:${COMPANY.phoneTel}`} className="inline-flex min-h-10 items-center gap-1.5 hover:text-bisqueLight"><Phone className="h-3.5 w-3.5 text-bisqueLight" />{COMPANY.phone}</a><ZaloWhatsApp size="sm" /></p>
        </div>
      </div>
    </footer>
  );
}

/** Thanh dính đáy trên điện thoại: giá "từ" + nút đặt phòng. */
export function MobileBar({ locale, bookHref, priceText }: { locale: Locale; bookHref: string; priceText: string }) {
  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 flex h-16 items-center justify-between border-t border-white/70 bg-white/85 px-4 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] backdrop-blur-xl backdrop-saturate-150 md:hidden">
      <div>
        <span className="block text-xs font-semibold uppercase tracking-wider text-ink/70">{t(locale, 'bar_label')}</span>
        <span className="text-sm font-bold text-tealBrand">{t(locale, 'bar_from')} {priceText}</span>
        <span className="text-xs text-ink/70">{t(locale, 'unit_night')}</span>
      </div>
      <a href={bookHref} className="inline-flex min-h-11 items-center rounded-[8px] bg-tealBrand px-6 text-sm font-semibold text-creamBg shadow-md active:bg-bisque">{t(locale, 'bar_book')}</a>
    </div>
  );
}
