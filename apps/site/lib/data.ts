import 'server-only';
import { getPayload } from 'payload';
import config from '@payload-config';
import { PROPERTIES, ROOM_TYPES, TREATMENTS, type PropertyContent } from './content';
import type { Locale } from './locales';
import { findPage } from './pages';

/** Dạng dữ liệu các trang dùng, đã chọn đúng ngôn ngữ. */
export type PropertyView = {
  slug: string; pmsCode: string; name: string; shortName: string; category: PropertyContent['category'];
  tag: string; address: string; description: string; highlights: { icon: string; text: string }[];
  image: string; imageFit: 'cover' | 'contain'; brandColor: string; priceFrom: number; priceUnit: 'night' | 'treatment';
};
export type RoomTypeView = { slug: string; name: string; summary: string; priceFrom: number; maxGuests?: number; image?: string };
export type TreatmentView = { slug: string; name: string; minutes: number; summary: string; price: number };

const fromDefault = (p: PropertyContent, l: Locale): PropertyView => ({
  slug: p.slug, pmsCode: p.pmsCode, name: p.name, shortName: p.shortName, category: p.category,
  tag: p.tag[l], address: p.address[l], description: p.description[l],
  highlights: p.highlights.map((h) => ({ icon: h.icon, text: h.text[l] })),
  image: p.imagePath, imageFit: p.imageFit, brandColor: p.brandColor, priceFrom: p.priceFrom, priceUnit: p.priceUnit,
});

/** CMS chưa sẵn sàng (chưa có CSDL khi build, hoặc chưa nhập nội dung) thì dùng nội dung mặc định. */
async function cms() {
  if (!process.env.SITE_DATABASE_URL && !process.env.DATABASE_URI) return null;
  try { return await getPayload({ config }); } catch { return null; }
}

type MediaDoc = { url?: string | null } | string | number | null | undefined;
const mediaUrl = (m: MediaDoc, fallback?: string | null) => (m && typeof m === 'object' && m.url ? m.url : fallback || undefined);

export async function getProperties(locale: Locale): Promise<PropertyView[]> {
  const p = await cms();
  if (p) {
    try {
      const r = await p.find({ collection: 'properties', locale, sort: 'order', limit: 50, depth: 1 });
      if (r.docs.length) {
        return r.docs.map((d) => {
          const def = PROPERTIES.find((x) => x.slug === d.slug);
          return {
            slug: d.slug, pmsCode: d.pmsCode, name: d.name, shortName: d.shortName, category: d.category,
            tag: d.tag ?? def?.tag[locale] ?? '', address: d.address, description: d.description ?? '',
            highlights: (d.highlights ?? []).map((h: { icon?: string | null; text?: string | null }) => ({ icon: h.icon ?? 'sparkles', text: h.text ?? '' })),
            image: mediaUrl(d.heroImage as MediaDoc, d.imagePath) ?? def?.imagePath ?? '/img/b-hero.jpg',
            imageFit: (d.imageFit as 'cover' | 'contain') ?? 'cover', brandColor: d.brandColor ?? '#134E4A',
            priceFrom: d.priceFrom ?? 0, priceUnit: (d.priceUnit as 'night' | 'treatment') ?? 'night',
          };
        });
      }
    } catch { /* bảng chưa tạo: dùng mặc định */ }
  }
  return PROPERTIES.map((x) => fromDefault(x, locale));
}

export async function getProperty(slug: string, locale: Locale) {
  return (await getProperties(locale)).find((p) => p.slug === slug) ?? null;
}

export async function getRoomTypes(propertySlug: string, locale: Locale): Promise<RoomTypeView[]> {
  const p = await cms();
  if (p) {
    try {
      const prop = await p.find({ collection: 'properties', where: { slug: { equals: propertySlug } }, limit: 1 });
      if (prop.docs[0]) {
        const r = await p.find({ collection: 'room-types', locale, where: { property: { equals: prop.docs[0].id } }, sort: 'order', limit: 50, depth: 1 });
        if (r.docs.length) return r.docs.map((d) => ({ slug: d.slug, name: d.name, summary: d.summary ?? '', priceFrom: d.priceFrom ?? 0, maxGuests: d.maxGuests ?? undefined, image: mediaUrl(d.image as MediaDoc, d.imagePath) }));
      }
    } catch { /* dùng mặc định */ }
  }
  return ROOM_TYPES.filter((r) => r.property === propertySlug).map((r) => ({ slug: r.slug, name: r.name[locale], summary: r.summary[locale], priceFrom: r.priceFrom, maxGuests: r.maxGuests, image: r.imagePath }));
}

export async function getTreatments(locale: Locale): Promise<TreatmentView[]> {
  const p = await cms();
  if (p) {
    try {
      const r = await p.find({ collection: 'treatments', locale, sort: 'order', limit: 50 });
      if (r.docs.length) return r.docs.map((d) => ({ slug: d.slug, name: d.name, minutes: d.minutes, summary: d.summary ?? '', price: d.price ?? 0 }));
    } catch { /* dùng mặc định */ }
  }
  return TREATMENTS.map((x) => ({ slug: x.slug, name: x.name, minutes: x.minutes, summary: x.summary[locale], price: x.price }));
}

export type PageView = { slug: string; title: string; intro: string; sections: { heading: string; body: string }[]; list?: 'offers' | 'posts' | 'jobs' };

/** Trang thông tin: bản CMS đã duyệt nếu có, không thì bản mặc định trong lib/pages.ts */
export async function getPage(slug: string, locale: Locale): Promise<PageView | null> {
  const def = findPage(slug);
  const p = await cms();
  if (p) {
    try {
      const r = await p.find({ collection: 'pages', locale, where: { slug: { equals: slug }, status: { equals: 'approved' } }, limit: 1 });
      const d = r.docs[0];
      if (d) return { slug, title: d.title, intro: d.intro ?? '', sections: (d.sections ?? []).map((x: { heading: string; body: string }) => ({ heading: x.heading, body: x.body })), list: def?.list };
    } catch { /* dùng mặc định */ }
  }
  if (!def) return null;
  return { slug, title: def.title[locale], intro: def.intro[locale], sections: def.sections.map((x) => ({ heading: x.h[locale], body: x.body[locale] })), list: def.list };
}
