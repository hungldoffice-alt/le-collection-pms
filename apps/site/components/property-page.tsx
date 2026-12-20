import Link from 'next/link';
import { ArrowRight, Clock, MapPin, Users } from 'lucide-react';
import type { Locale } from '@/lib/locales';
import type { PropertyView, RoomTypeView, TreatmentView } from '@/lib/data';
import { bookingUrl, formatVnd } from '@/lib/format';
import { COMING_SOON, COMPANY } from '@/lib/content';
import { u } from '@/lib/ui-text';
import { Icon } from './icon';
import { ContactCta, PageHero } from './page-shell';
import { ZaloWhatsApp } from './sections';

/** Trang một cơ sở: giới thiệu, điểm nổi bật, hạng phòng (hoặc liệu trình với spa), nút đặt mở /book của PMS. */
export function PropertyPage({ locale, p, rooms, treatments, others }: {
  locale: Locale; p: PropertyView; rooms: RoomTypeView[]; treatments: TreatmentView[]; others: PropertyView[];
}) {
  const isSpa = p.priceUnit === 'treatment';
  const soon = COMING_SOON.includes(p.pmsCode);
  const book = bookingUrl({ locale, property: p.pmsCode, source: 'property-page' });
  const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name}, ${p.address}`)}`;
  return (
    <>
      <PageHero locale={locale} title={p.name} intro={p.description} eyebrow={p.tag} image={p.image} imageFit={p.imageFit} imageBg={p.brandColor} />

      {soon && (
        <section aria-labelledby="soon-title" className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-5 rounded-2xl border border-bisque bg-white p-6 shadow-sm sm:p-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h2 id="soon-title" className="font-serif text-2xl font-semibold text-tealBrand sm:text-3xl">{u(locale, 'soon_title')}</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink/80">{u(locale, 'soon_text')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <a href={`tel:${COMPANY.phoneTel}`} className="inline-flex min-h-11 items-center rounded-lg bg-tealBrand px-5 text-sm font-bold text-creamBg hover:bg-bisque">{COMPANY.phone}</a>
              <a href={COMPANY.zalo} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center rounded-lg border border-tealBrand/25 px-5 text-sm font-bold text-tealBrand hover:border-bisque hover:text-bisque">Zalo</a>
            </div>
          </div>
        </section>
      )}

      <section className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 lg:grid-cols-3 lg:px-8">
        <div className="lg:col-span-2">
          <h2 className="mb-4 text-xs font-bold uppercase tracking-[0.2em] text-bisque">{u(locale, 'highlights')}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {p.highlights.map((h) => (
              <div key={h.text} className="flex items-center gap-3 rounded-xl border border-tealBrand/10 bg-white p-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-tealBrand/10 text-tealBrand"><Icon name={h.icon} className="h-5 w-5" /></span>
                <span className="text-sm font-medium text-ink">{h.text}</span>
              </div>
            ))}
          </div>
        </div>
        <aside className="rounded-xl border border-tealBrand/10 bg-white p-5">
          <h2 className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-bisque">{u(locale, 'address')}</h2>
          <p className="flex items-start gap-2 text-sm text-ink/85"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-bisque" aria-hidden="true" />{p.address}</p>
          <a href={map} target="_blank" rel="noopener" className="mt-2 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-tealBrand hover:text-bisque">{u(locale, 'open_map')} <ArrowRight className="h-3.5 w-3.5" /></a>
          {!isSpa && !soon && (
            <a href={book} className="mt-5 block rounded-lg bg-tealBrand px-4 py-3 text-center text-sm font-semibold text-creamBg hover:bg-bisque">{u(locale, 'book_room')}</a>
          )}
        </aside>
      </section>

      {!isSpa && rooms.length > 0 && (
        <section id="rooms" className="mx-auto max-w-7xl scroll-mt-28 px-4 pb-4 sm:px-6 lg:px-8">
          <h2 className="font-serif text-3xl font-semibold text-tealBrand">{u(locale, 'rooms_title')}</h2>
          <p className="mb-6 mt-1 text-xs text-ink/65">{u(locale, 'rooms_note')}</p>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((r) => (
              <article key={r.slug} className="flex flex-col overflow-hidden rounded-xl border border-tealBrand/10 bg-white shadow-sm transition-shadow hover:shadow-lg">
                {r.image && <img src={r.image} alt={r.name} loading="lazy" className="aspect-[4/3] w-full object-cover" />}
                <div className="flex flex-1 flex-col p-5">
                  <h3 className="font-serif text-xl font-semibold text-tealBrand">{r.name}</h3>
                  {r.summary && <p className="mt-1 text-xs leading-relaxed text-ink/70">{r.summary}</p>}
                  {r.maxGuests ? <p className="mt-2 flex items-center gap-1.5 text-xs text-ink/70"><Users className="h-3.5 w-3.5 text-bisque" />{u(locale, 'guests_max', { n: r.maxGuests })}</p> : null}
                  <div className="mt-auto flex items-end justify-between gap-3 pt-4">
                    {r.priceFrom > 0 ? (
                      <p className="text-sm"><span className="text-xs text-ink/70">{u(locale, 'from')} </span><strong className="text-tealBrand">{formatVnd(r.priceFrom, locale)}</strong><span className="text-xs text-ink/70"> {u(locale, 'per_night')}</span></p>
                    ) : <span />}
                    {!soon && <a href={book} className="shrink-0 inline-flex min-h-11 items-center rounded-md bg-tealBrand px-3.5 py-2 text-xs font-semibold text-creamBg hover:bg-bisque">{u(locale, 'book_room')}</a>}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {isSpa && (
        <section id="treatments" className="mx-auto max-w-7xl scroll-mt-28 px-4 pb-4 sm:px-6 lg:px-8">
          <h2 className="font-serif text-3xl font-semibold text-tealBrand">{u(locale, 'treatments_title')}</h2>
          <p className="mb-6 mt-1 text-xs text-ink/65">{u(locale, 'spa_note')}</p>
          <div className="divide-y divide-tealBrand/10 rounded-xl border border-tealBrand/10 bg-white">
            {treatments.map((x) => (
              <div key={x.slug} className="flex items-center justify-between gap-4 p-5">
                <div>
                  <h3 className="font-serif text-xl font-semibold text-tealBrand">{x.name}</h3>
                  {x.summary && <p className="mt-0.5 text-xs text-ink/70">{x.summary}</p>}
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-ink/70"><Clock className="h-3.5 w-3.5 text-bisque" />{u(locale, 'minutes', { n: x.minutes })}</p>
                </div>
                {x.price > 0 && <strong className="shrink-0 text-sm text-tealBrand">{formatVnd(x.price, locale)}</strong>}
              </div>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-ink">{u(locale, 'spa_book')}:</span>
            <a href={`tel:${COMPANY.phoneTel}`} className="rounded-lg bg-tealBrand px-4 py-2 text-sm font-bold text-creamBg hover:bg-bisque">{COMPANY.phone}</a>
            <ZaloWhatsApp />
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-12 sm:px-6 lg:px-8">
          <h2 className="mb-5 font-serif text-2xl font-semibold text-tealBrand">{u(locale, 'other_props')}</h2>
          <div className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-4 md:px-0">
            {others.map((o) => (
              <Link key={o.slug} href={`/${locale}/${o.slug}`} className="group min-w-[70%] snap-start overflow-hidden rounded-xl border border-tealBrand/10 bg-white sm:min-w-[40%] md:min-w-0">
                <div className="aspect-[4/3] overflow-hidden" style={o.imageFit === 'contain' ? { background: o.brandColor } : undefined}>
                  <img src={o.image} alt="" loading="lazy" className={`h-full w-full transition-transform duration-500 group-hover:scale-105 ${o.imageFit === 'contain' ? 'object-contain p-6' : 'object-cover'}`} />
                </div>
                <div className="p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-bisque">{o.tag}</p>
                  <h3 className="font-serif text-lg font-semibold text-tealBrand group-hover:text-bisque">{o.shortName}</h3>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
      <ContactCta locale={locale} />
    </>
  );
}
