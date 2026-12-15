import Link from 'next/link';
import { ArrowRight, CalendarDays, Mail } from 'lucide-react';
import type { Locale } from '@/lib/locales';
import type { JobView, OfferView, PostView } from '@/lib/data';
import { formatDate } from '@/lib/format';
import { u } from '@/lib/ui-text';
import { Prose } from './page-shell';
import { findPage } from '@/lib/pages';

const Empty = ({ locale }: { locale: Locale }) => (
  <p className="rounded-xl border border-dashed border-tealBrand/25 bg-white p-6 text-center text-sm text-ink/70">{u(locale, 'empty_list')}</p>
);

export function OfferList({ locale, offers }: { locale: Locale; offers: OfferView[] }) {
  return (
    <section className="mx-auto max-w-5xl px-4 pb-4 sm:px-6">
      {offers.length === 0 ? (
        <div className="space-y-4">
          <Empty locale={locale} />
          <p className="text-center text-sm">
            <Link href={`/${locale}/le-circle`} className="font-semibold text-tealBrand hover:text-bisque">Le Circle</Link>
            <span className="text-ink/50"> · </span>
            <Link href={`/${locale}/phieu-qua`} className="font-semibold text-tealBrand hover:text-bisque">{findPage('phieu-qua')!.title[locale]}</Link>
          </p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          {offers.map((o) => (
            <article key={o.slug} className="overflow-hidden rounded-xl border border-tealBrand/10 bg-white shadow-sm">
              {o.image && <img src={o.image} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />}
              <div className="p-5">
                <h2 className="font-serif text-2xl font-semibold text-tealBrand">{o.title}</h2>
                <p className="mt-2 text-sm text-ink/80">{o.summary}</p>
                {o.conditions && <div className="mt-3 rounded-lg bg-creamBg p-3 text-xs"><Prose text={o.conditions} /></div>}
                {o.validUntil && <p className="mt-3 flex items-center gap-1.5 text-xs text-ink/60"><CalendarDays className="h-3.5 w-3.5 text-bisque" />{u(locale, 'valid_until')} {formatDate(o.validUntil, locale)}</p>}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function PostList({ locale, posts }: { locale: Locale; posts: PostView[] }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-4 sm:px-6">
      {posts.length === 0 ? <Empty locale={locale} /> : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {posts.map((p) => (
            <Link key={p.slug} href={`/${locale}/cam-nang/${p.slug}`} className="group overflow-hidden rounded-xl border border-tealBrand/10 bg-white shadow-sm hover:shadow-lg">
              {p.cover && <img src={p.cover} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform duration-500 group-hover:scale-105" />}
              <div className="p-5">
                <p className="text-[11px] text-ink/55">{formatDate(p.publishedAt, locale)}</p>
                <h2 className="mt-1 font-serif text-xl font-semibold text-tealBrand group-hover:text-bisque">{p.title}</h2>
                {p.excerpt && <p className="mt-2 line-clamp-3 text-xs text-ink/75">{p.excerpt}</p>}
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-tealBrand">{u(locale, 'read_more')} <ArrowRight className="h-3.5 w-3.5" /></span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export function JobList({ locale, jobs }: { locale: Locale; jobs: JobView[] }) {
  return (
    <section className="mx-auto max-w-3xl px-4 pb-4 sm:px-6">
      {jobs.length === 0 ? <Empty locale={locale} /> : (
        <div className="space-y-4">
          {jobs.map((j) => (
            <article key={j.id} className="rounded-xl border border-tealBrand/10 bg-white p-5">
              <h2 className="font-serif text-xl font-semibold text-tealBrand">{j.title}</h2>
              {j.property && <p className="text-xs font-semibold uppercase tracking-wider text-bisque">{j.property}</p>}
              <div className="mt-2"><Prose text={j.summary} /></div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-ink/60">
                {j.closesAt ? <span>{u(locale, 'valid_until')} {formatDate(j.closesAt, locale)}</span> : <span />}
                <a href={`mailto:${j.applyEmail}?subject=${encodeURIComponent(j.title)}`} className="inline-flex items-center gap-1.5 rounded-md bg-tealBrand px-3.5 py-2 font-semibold text-creamBg hover:bg-bisque"><Mail className="h-3.5 w-3.5" />{u(locale, 'apply')}</a>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
