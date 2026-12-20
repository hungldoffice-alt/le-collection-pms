'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ArrowRight, MapPin } from 'lucide-react';
import type { PropertyView } from '@/lib/data';
import type { Locale } from '@/lib/locales';
import { t } from '@/lib/i18n';
import { formatVnd } from '@/lib/format';
import { Icon } from './icon';
import { useReveal } from './reveal';

type Filter = 'all' | PropertyView['category'];

/** Lưới 5 cơ sở có bộ lọc. Máy tính: 2 thẻ lớn + 3 thẻ; điện thoại: dải vuốt ngang. */
export function PropertyGrid({ locale, properties, bookHrefs, heading }: { locale: Locale; properties: PropertyView[]; bookHrefs: Record<string, string>; heading?: React.ReactNode }) {
  const [f, setF] = useState<Filter>('all');
  const list = f === 'all' ? properties : properties.filter((p) => p.category === f);
  const n = list.length;
  const grid = useRef<HTMLDivElement>(null);
  useReveal(grid, [f]);
  const big = (i: number) => (n === 5 && i < 2) || n === 4 || n === 2 || n === 1;
  const span = (i: number) =>
    (n === 1 ? 'md:col-span-2 lg:col-span-6' : big(i) ? 'lg:col-span-3' : 'lg:col-span-2') + (n % 2 === 1 && i === n - 1 && n > 1 ? ' md:col-span-2' : '');
  const filters: { k: Filter; label: string }[] = [
    { k: 'all', label: `${t(locale, 'filter_all')} (${properties.length})` },
    { k: 'boutique', label: t(locale, 'filter_boutique') },
    { k: 'resort', label: t(locale, 'filter_resort') },
    { k: 'wellness', label: t(locale, 'filter_wellness') },
  ];
  return (
    <>
      <div className="mb-10 flex flex-col justify-between gap-6 md:flex-row md:items-end">
      {heading}
      <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {filters.map((x) => (
          <button key={x.k} type="button" onClick={() => setF(x.k)} aria-pressed={f === x.k}
            className={`shrink-0 inline-flex min-h-11 items-center rounded-full px-4 py-2 text-xs transition-all sm:text-sm ${f === x.k ? 'bg-tealBrand font-semibold text-creamBg' : 'border border-tealBrand/20 bg-white font-medium text-ink hover:border-tealBrand'}`}>
            {x.label}
          </button>
        ))}
      </div>
      </div>
      <div ref={grid} className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 md:scroll-px-0 items-start gap-6 overflow-x-auto px-4 pb-4 md:mx-0 md:grid md:grid-cols-2 md:items-stretch md:overflow-visible md:px-0 lg:grid-cols-6">
        {list.map((p, i) => (
          <article key={p.slug} data-reveal className={`${span(i)} group flex min-w-[84%] snap-start flex-col justify-between overflow-hidden rounded-[12px] border border-tealBrand/[0.12] bg-white shadow-sm transition-all duration-300 hover:shadow-xl sm:min-w-[46%] md:min-w-0`}>
            <div>
              <div className={`relative overflow-hidden bg-creamDark ${big(i) ? 'aspect-[16/9]' : 'aspect-[4/3]'}`}>
                <img src={p.image} alt={p.name} loading="lazy" className={`lc-zoom-img h-full w-full ${p.imageFit === 'contain' ? 'object-contain' : 'object-cover'}`} style={p.imageFit === 'contain' ? { background: p.brandColor } : undefined} />
                <span className="absolute left-3.5 top-3.5 rounded-md bg-tealBrand/90 px-3 py-1 text-xs font-semibold tracking-wide text-creamBg">{p.tag}</span>
                {p.priceFrom > 0 && (
                  <div className="absolute bottom-3 right-3 rounded-md bg-white/95 px-3 py-1 text-xs font-bold text-tealBrand" title={t(locale, 'price_sample')}>
                    {t(locale, 'price_from')} {formatVnd(p.priceFrom, locale)}<span className="font-normal text-ink/70">{t(locale, p.priceUnit === 'night' ? 'unit_night' : 'unit_treatment')}</span>
                  </div>
                )}
              </div>
              <div className="p-5">
                <h3 className="mb-1.5 font-serif text-xl font-semibold leading-snug text-tealBrand transition-colors group-hover:text-bisque sm:text-2xl">
                  <Link href={`/${locale}/${p.slug}`}>{p.name}</Link>
                </h3>
                <p className="mb-4 flex items-start gap-1.5 text-xs text-ink/70"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-bisque" />{p.address}</p>
                <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
                  {p.highlights.map((h) => (
                    <div key={h.text} className="flex flex-col items-center rounded-lg bg-creamBg/70 p-1.5 text-center">
                      <Icon name={h.icon} className="mb-1 h-4 w-4 text-tealBrand" />
                      <span className="text-xs font-medium leading-tight text-ink/85">{h.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 px-5 pb-5 pt-2">
              <Link href={`/${locale}/${p.slug}`} className="inline-flex min-h-11 items-center gap-1 py-2 text-xs font-semibold text-tealBrand transition-colors hover:text-bisque">
                {t(locale, 'card_details')} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <a href={bookHrefs[p.pmsCode]} className="inline-flex min-h-11 items-center rounded-[6px] bg-tealBrand px-4 py-2 text-xs font-semibold text-creamBg transition-colors hover:bg-bisque">{t(locale, 'card_book')}</a>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
