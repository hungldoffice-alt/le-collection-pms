import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LOCALES, isLocale } from '@/lib/locales';
import { PROPERTIES } from '@/lib/content';
import { getProperties, getProperty, getRoomTypes, getTreatments } from '@/lib/data';
import { PropertyPage } from '@/components/property-page';

export const revalidate = 300;
export const dynamicParams = true;
export const generateStaticParams = () => LOCALES.flatMap((locale) => PROPERTIES.map((p) => ({ locale, slug: p.slug })));

type P = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return {};
  const p = await getProperty(slug, locale);
  if (!p) return {};
  return {
    title: p.name, description: p.description,
    alternates: { canonical: `/${locale}/${slug}`, languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}/${slug}`])) },
    openGraph: { images: p.imageFit === 'cover' ? [p.image] : undefined },
  };
}

export default async function SlugPage({ params }: P) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const all = await getProperties(locale);
  const p = all.find((x) => x.slug === slug);
  if (!p) notFound();
  const [rooms, treatments] = await Promise.all([getRoomTypes(slug, locale), p.priceUnit === 'treatment' ? getTreatments(locale) : Promise.resolve([])]);
  return <PropertyPage locale={locale} p={p} rooms={rooms} treatments={treatments} others={all.filter((x) => x.slug !== slug)} />;
}
