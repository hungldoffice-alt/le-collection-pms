import { notFound } from 'next/navigation';
import { isLocale } from '@/lib/locales';
import { getPosts, getProperties } from '@/lib/data';
import { bookingUrl } from '@/lib/format';
import { GuestApp } from '@/components/guest-app';

export const revalidate = 300;

export default async function GuestAppPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const [properties, posts] = await Promise.all([getProperties(locale), getPosts(locale)]);
  return (
    <GuestApp
      locale={locale}
      properties={properties}
      posts={posts.slice(0, 4)}
      bookHref={bookingUrl({ locale, source: 'app' })}
      pmsOrigin={process.env.NEXT_PUBLIC_PMS_URL || ''}
    />
  );
}
