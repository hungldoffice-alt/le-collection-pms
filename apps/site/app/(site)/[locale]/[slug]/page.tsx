import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LOCALES, isLocale } from '@/lib/locales';
import { PROPERTIES } from '@/lib/content';
import { ALL_PAGES } from '@/lib/pages';
import { emptyListSlugs, getJobs, getOffers, getPage, getPosts, getProperties, getProperty, getRoomTypes, getTreatments } from '@/lib/data';
import { JobList, OfferList, PostList } from '@/components/listings';
import { PropertyPage } from '@/components/property-page';
import { InfoPage } from '@/components/info-page';

export const revalidate = 300;
export const dynamicParams = true;
export const generateStaticParams = () =>
  LOCALES.flatMap((locale) => [...PROPERTIES.map((p) => p.slug), ...ALL_PAGES.map((p) => p.slug)].map((slug) => ({ locale, slug })));

type P = { params: Promise<{ locale: string; slug: string }> };
const alternates = (locale: string, slug: string) => ({ canonical: `/${locale}/${slug}`, languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}/${slug}`])) });

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return {};
  const p = await getProperty(slug, locale);
  if (p) return { title: p.name, description: p.description, alternates: alternates(locale, slug), openGraph: { images: p.imageFit === 'cover' ? [p.image] : undefined } };
  const page = await getPage(slug, locale);
  if (!page) return {};
  // Danh sách CMS chưa có bài nào được duyệt: giữ đường dẫn nhưng không cho máy tìm kiếm lập chỉ mục
  const empty = page.list ? (await emptyListSlugs(locale)).includes(slug) : false;
  return { title: page.title, description: page.intro, alternates: alternates(locale, slug), ...(empty ? { robots: { index: false, follow: true } } : {}) };
}

export default async function SlugPage({ params }: P) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const all = await getProperties(locale);
  const p = all.find((x) => x.slug === slug);
  if (p) {
    const [rooms, treatments] = await Promise.all([getRoomTypes(slug, locale), p.priceUnit === 'treatment' ? getTreatments(locale) : Promise.resolve([])]);
    return <PropertyPage locale={locale} p={p} rooms={rooms} treatments={treatments} others={all.filter((x) => x.slug !== slug)} />;
  }
  const page = await getPage(slug, locale);
  if (!page) notFound();
  const list =
    page.list === 'offers' ? <OfferList locale={locale} offers={await getOffers(locale)} />
    : page.list === 'posts' ? <PostList locale={locale} posts={await getPosts(locale)} />
    : page.list === 'jobs' ? <JobList locale={locale} jobs={await getJobs(locale)} />
    : null;
  return <InfoPage locale={locale} page={page}>{list}</InfoPage>;
}
