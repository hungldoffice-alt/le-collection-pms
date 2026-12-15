import { isLocale } from '@/lib/locales';
import { notFound } from 'next/navigation';
import { t } from '@/lib/i18n';
import { getProperties } from '@/lib/data';
import { HERO_IMAGES } from '@/lib/content';
import { bookingUrl } from '@/lib/format';
import { Hero } from '@/components/hero';
import { BookingBar } from '@/components/booking-bar';
import { PropertyGrid } from '@/components/property-grid';
import { Perks, Reviews, SpaBlock } from '@/components/sections';

export const revalidate = 300;

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const properties = await getProperties(locale);
  return (
    <>
      <Hero locale={locale} images={HERO_IMAGES} />
      <BookingBar locale={locale} bookBase={bookingUrl({ locale, source: 'booking-bar' })}
        options={properties.map((p) => ({ code: p.pmsCode, name: p.name, slug: p.slug, spa: p.priceUnit === 'treatment' }))} />
      <section id="properties" className="mx-auto max-w-7xl scroll-mt-28 px-4 pb-12 pt-14 sm:px-6 md:pt-20 lg:px-8">
        <PropertyGrid locale={locale} properties={properties} bookHrefs={Object.fromEntries(properties.map((p) => [p.pmsCode, bookingUrl({ locale, property: p.pmsCode, source: 'card' })]))}
          heading={<div>
            <span className="mb-2 block text-xs font-bold uppercase tracking-[0.2em] text-bisque">{t(locale, 'sec_prop_eyebrow')}</span>
            <h2 className="font-serif text-3xl font-semibold text-tealBrand sm:text-4xl">{t(locale, 'sec_prop_title')}</h2>
          </div>} />
      </section>
      <Perks locale={locale} />
      <SpaBlock locale={locale} />
      <Reviews locale={locale} />
    </>
  );
}
