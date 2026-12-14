import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LOCALES, isLocale } from '@/lib/locales';
import { getPost } from '@/lib/data';
import { formatDate } from '@/lib/format';
import { ContactCta, PageHero, Prose } from '@/components/page-shell';

export const revalidate = 300;
type P = { params: Promise<{ locale: string; post: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale, post } = await params;
  if (!isLocale(locale)) return {};
  const p = await getPost(post, locale);
  return p ? { title: p.title, description: p.excerpt, alternates: { canonical: `/${locale}/cam-nang/${post}`, languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}/cam-nang/${post}`])) }, openGraph: { images: p.cover ? [p.cover] : undefined } } : {};
}

export default async function PostPage({ params }: P) {
  const { locale, post } = await params;
  if (!isLocale(locale)) notFound();
  const p = await getPost(post, locale);
  if (!p) notFound();
  return (
    <>
      <PageHero locale={locale} title={p.title} intro={p.excerpt} eyebrow={formatDate(p.publishedAt, locale)} image={p.cover} />
      <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6"><Prose text={p.body} /></article>
      <ContactCta locale={locale} />
    </>
  );
}
