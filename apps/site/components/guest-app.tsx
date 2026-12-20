'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CalendarCheck, Compass, CreditCard, Gift, Home, KeyRound, MessageSquareHeart, Phone, RotateCcw, Trash2, WifiOff } from 'lucide-react';
import { useReveal } from './reveal';
import { LOCALES, LOCALE_LABEL, LOCALE_NAME, type Locale } from '@/lib/locales';
import type { PostView, PropertyView } from '@/lib/data';
import { formatVnd } from '@/lib/format';
import { COMPANY } from '@/lib/content';
import { findPage } from '@/lib/pages';
import { u, type UiKey } from '@/lib/ui-text';
import { parseTripLink, type TripLink } from '@/lib/trip-link';

type Tab = 'explore' | 'trip' | 'return';
const STORE = 'lc-trip-links';

const KIND: Record<TripLink['kind'], { key: UiKey; Icon: typeof KeyRound }> = {
  checkin: { key: 'trip_checkin', Icon: KeyRound },
  stay: { key: 'trip_scan', Icon: Home },
  pay: { key: 'trip_pay', Icon: CreditCard },
  survey: { key: 'trip_survey', Icon: MessageSquareHeart },
};

/** App khách 3 thẻ: Khám phá, Chuyến đi, Trở về. Dữ liệu chuyến đi chỉ nằm trong máy khách (localStorage). */
export function GuestApp({ locale, properties, posts, bookHref, pmsOrigin, hide = [] }: {
  locale: Locale; properties: PropertyView[]; posts: PostView[]; bookHref: string; pmsOrigin: string; hide?: string[];
}) {
  const [tab, setTab] = useState<Tab>('explore');
  // Chuyển tab trên điện thoại: khung mới trượt ngang theo hướng tab (sang phải thì vào từ phải)
  const prev = useRef<Tab>('explore');
  const order: Tab[] = ['explore', 'trip', 'return'];
  const dx = order.indexOf(tab) >= order.indexOf(prev.current) ? 16 : -16;
  useEffect(() => { prev.current = tab; }, [tab]);
  const panel = useRef<HTMLElement>(null);
  useReveal(panel, [tab]);
  const [links, setLinks] = useState<TripLink[]>([]);
  const [input, setInput] = useState('');
  const [err, setErr] = useState(false);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const h = location.hash.slice(1);
    if (h === 'trip' || h === 'return' || h === 'explore') setTab(h);
    try { setLinks((JSON.parse(localStorage.getItem(STORE) || '[]') as unknown[]).map((x) => parseTripLink(String((x as TripLink).url), pmsOrigin)).filter((x): x is TripLink => !!x)); } catch { /* bỏ qua */ }
    const on = () => setOnline(navigator.onLine);
    on();
    addEventListener('online', on); addEventListener('offline', on);
    return () => { removeEventListener('online', on); removeEventListener('offline', on); };
  }, [pmsOrigin]);

  const go = (t: Tab) => { setTab(t); history.replaceState(null, '', `#${t}`); scrollTo({ top: 0 }); };
  const save = (next: TripLink[]) => { setLinks(next); localStorage.setItem(STORE, JSON.stringify(next)); };
  const add = () => {
    const l = parseTripLink(input.trim(), pmsOrigin);
    if (!l) { setErr(true); return; }
    setErr(false); setInput('');
    save([l, ...links.filter((x) => x.url !== l.url)].slice(0, 12));
  };

  const tabs: { k: Tab; key: UiKey; Icon: typeof Compass }[] = [
    { k: 'explore', key: 'app_explore', Icon: Compass },
    { k: 'trip', key: 'app_trip', Icon: CalendarCheck },
    { k: 'return', key: 'app_return', Icon: RotateCcw },
  ];

  return (
    <div className="mx-auto min-h-dvh max-w-md pb-[calc(5rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-tealBrand px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] text-creamBg">
        <Link href={`/${locale}`} className="flex items-center gap-2.5">
          <img src="/brand/lc-mark.svg" alt="" className="h-8 w-auto" />
          <span className="font-serif text-lg font-bold uppercase tracking-widest">Le Collection</span>
        </Link>
        <div className="flex rounded-md border border-white/25 p-0.5 text-xs font-semibold" aria-label="Language">
          {LOCALES.map((l) => (
            <Link key={l} href={`/app/${l}#${tab}`} hrefLang={l} lang={l} aria-label={`${LOCALE_LABEL[l]} – ${LOCALE_NAME[l]}`} className={`inline-flex min-h-9 items-center rounded px-2 py-1 ${l === locale ? 'bg-white text-tealBrand' : ''}`}>{LOCALE_LABEL[l]}</Link>
          ))}
        </div>
      </header>

      {!online && (
        <p className="flex items-center gap-2 bg-bisque/15 px-4 py-2 text-xs text-ink"><WifiOff className="h-4 w-4 shrink-0 text-bisque" />{u(locale, 'offline')}</p>
      )}

      <main ref={panel} key={tab} className="lc-panel-in px-4 pt-5" style={{ '--dx': `${dx}px` } as React.CSSProperties}>
        {tab === 'explore' && (
          <div className="space-y-6">
            <div className="space-y-4">
              {properties.map((p) => (
                <Link key={p.slug} data-reveal href={`/${locale}/${p.slug}`} className="block overflow-hidden rounded-2xl bg-white shadow-sm transition-transform active:scale-[0.99]">
                  <div className="aspect-[16/9]" style={p.imageFit === 'contain' ? { background: p.brandColor } : undefined}>
                    <img src={p.image} alt="" loading="lazy" className={`h-full w-full ${p.imageFit === 'contain' ? 'object-contain p-8' : 'object-cover'}`} />
                  </div>
                  <div className="flex items-end justify-between gap-3 p-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-bisque">{p.tag}</p>
                      <h2 className="font-serif text-xl font-semibold text-tealBrand">{p.shortName}</h2>
                    </div>
                    {p.priceFrom > 0 && <p className="shrink-0 text-right text-xs text-ink/70">{u(locale, 'from')}<br /><strong className="text-sm text-tealBrand">{formatVnd(p.priceFrom, locale)}</strong></p>}
                  </div>
                </Link>
              ))}
            </div>
            {posts.length > 0 && (
              <section>
                <h2 className="mb-3 font-serif text-xl font-semibold text-tealBrand">{findPage('cam-nang')!.title[locale]}</h2>
                <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4">
                  {posts.map((p) => (
                    <Link key={p.slug} href={`/${locale}/cam-nang/${p.slug}`} className="min-w-[70%] snap-start rounded-xl bg-white p-4 shadow-sm">
                      <p className="font-semibold text-tealBrand">{p.title}</p>
                      {p.excerpt && <p className="mt-1 line-clamp-2 text-xs text-ink/70">{p.excerpt}</p>}
                    </Link>
                  ))}
                </div>
              </section>
            )}
            <div className="grid grid-cols-2 gap-3 text-sm font-semibold">
              {['di-chuyen', 'diem-den', 'hoi-dap', 'uu-dai'].filter((slug) => !hide.includes(slug)).map((slug) => (
                <Link key={slug} href={`/${locale}/${slug}`} className="rounded-xl border border-tealBrand/15 bg-white p-4 text-tealBrand">{findPage(slug)!.title[locale]}</Link>
              ))}
            </div>
          </div>
        )}

        {tab === 'trip' && (
          <div className="space-y-5">
            <section className="rounded-2xl bg-white p-5 shadow-sm">
              <h1 className="font-serif text-2xl font-semibold text-tealBrand">{u(locale, 'trip_title')}</h1>
              <p className="mt-1 text-xs leading-relaxed text-ink/70">{u(locale, 'trip_text')}</p>
              <label className="mt-4 block text-xs font-semibold text-ink/70" htmlFor="trip-link">{u(locale, 'trip_paste')}</label>
              <input id="trip-link" value={input} onChange={(e) => { setInput(e.target.value); setErr(false); }} inputMode="url" autoComplete="off"
                className="mt-1 h-12 w-full rounded-lg border border-tealBrand/20 px-3 text-sm outline-none focus:border-tealBrand" placeholder="https://…" />
              {err && <p className="mt-1.5 text-xs text-[#A8442C]" role="alert">{u(locale, 'trip_bad_link')}</p>}
              <button type="button" onClick={add} className="mt-3 h-12 w-full rounded-lg bg-tealBrand text-sm font-semibold text-creamBg active:bg-bisque">{u(locale, 'trip_save')}</button>
            </section>
            <section>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-bisque">{u(locale, 'trip_saved')}</h2>
              {links.length === 0 ? <p className="rounded-xl border border-dashed border-tealBrand/25 p-4 text-center text-xs text-ink/70">{u(locale, 'trip_empty')}</p> : (
                <ul className="space-y-2">
                  {links.map((l) => {
                    const { key, Icon } = KIND[l.kind];
                    return (
                      <li key={l.url} className="flex items-center gap-2 rounded-xl bg-white p-2 shadow-sm">
                        <a href={l.url} className="flex min-h-11 flex-1 items-center gap-3 px-2 text-sm font-semibold text-tealBrand">
                          <Icon className="h-5 w-5 text-bisque" aria-hidden="true" />{u(locale, key)}
                        </a>
                        <button type="button" onClick={() => save(links.filter((x) => x.url !== l.url))} className="flex h-11 w-11 items-center justify-center rounded-lg text-ink/70" aria-label={u(locale, 'trip_forget')}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-3 text-xs leading-relaxed text-ink/65">{u(locale, 'trip_stay_hint')}</p>
            </section>
          </div>
        )}

        {tab === 'return' && (
          <div className="space-y-4">
            <section className="rounded-2xl bg-tealBrand p-5 text-creamBg">
              <h1 className="font-serif text-2xl font-semibold">{u(locale, 'return_title')}</h1>
              <p className="mt-1 text-sm text-creamBg/85">{u(locale, 'return_text')}</p>
              <a href={bookHref} className="mt-4 flex h-12 items-center justify-center rounded-lg bg-white text-sm font-semibold text-tealBrand active:bg-bisque active:text-white">{u(locale, 'rebook')}</a>
            </section>
            <div className="grid grid-cols-2 gap-3">
              <Link href={`/${locale}/le-circle`} className="rounded-xl bg-white p-4 shadow-sm">
                <RotateCcw className="mb-2 h-5 w-5 text-bisque" /><span className="text-sm font-semibold text-tealBrand">Le Circle</span>
              </Link>
              <Link href={`/${locale}/phieu-qua`} className="rounded-xl bg-white p-4 shadow-sm">
                <Gift className="mb-2 h-5 w-5 text-bisque" /><span className="text-sm font-semibold text-tealBrand">{findPage('phieu-qua')!.title[locale]}</span>
              </Link>
            </div>
            <a href={`tel:${COMPANY.phoneTel}`} className="flex items-center justify-center gap-2 rounded-xl border border-tealBrand/20 bg-white p-4 text-sm font-bold text-tealBrand">
              <Phone className="h-4 w-4" />{COMPANY.phone}
            </a>
          </div>
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-tealBrand/10 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md" aria-label="App">
        <div className="mx-auto grid max-w-md grid-cols-3">
          {tabs.map(({ k, key, Icon }) => (
            <button key={k} type="button" onClick={() => go(k)} aria-current={tab === k ? 'page' : undefined}
              className={`flex h-16 flex-col items-center justify-center gap-1 text-xs font-semibold ${tab === k ? 'text-tealBrand' : 'text-ink/70'}`}>
              <Icon className="h-5 w-5" aria-hidden="true" />{u(locale, key)}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
