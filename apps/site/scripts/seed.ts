/**
 * Nạp nội dung mặc định (lib/content.ts, lib/pages.ts) vào CMS. Chạy lại được: bản ghi đã có (cùng slug) thì bỏ qua,
 * để không ghi đè nội dung người biên tập đã sửa.
 *   pnpm --filter @lc/site seed
 * Trang thông tin nạp ở trạng thái "Chờ duyệt": web vẫn hiện bản mặc định cho tới khi người duyệt chuyển "Đã duyệt".
 */
import { getPayload } from 'payload';
import config from '@payload-config';
import { COMPANY, PROPERTIES, ROOM_TYPES, TREATMENTS } from '../lib/content';
import { ALL_PAGES } from '../lib/pages';
import { LOCALES, type Locale } from '../lib/locales';

const payload = await getPayload({ config });
const OTHER = LOCALES.filter((l) => l !== 'vi');

async function upsert(collection: 'properties' | 'treatments' | 'pages', slug: string, base: Record<string, unknown>, perLocale: (l: Locale, rowIds: string[]) => Record<string, unknown>) {
  const found = await payload.find({ collection, where: { slug: { equals: slug } }, limit: 1 });
  if (found.docs[0]) return { id: found.docs[0].id, created: false };
  const doc = await payload.create({ collection, locale: 'vi', data: { slug, ...base, ...perLocale('vi', []) } as never });
  // Dòng của mảng (điểm nổi bật, mục trang) phải ghi kèm id đã tạo, không thì Payload xoá dòng cũ và mất chữ của ngôn ngữ trước
  const saved = doc as { highlights?: { id?: string | null }[] | null; sections?: { id?: string | null }[] | null };
  const rowIds = (saved.highlights ?? saved.sections ?? []).map((r) => String(r.id));
  for (const l of OTHER) await payload.update({ collection, id: doc.id, locale: l, data: perLocale(l, rowIds) as never });
  return { id: doc.id, created: true };
}

let made = 0;
const propIds: Record<string, string | number> = {};
for (const p of PROPERTIES) {
  const r = await upsert('properties', p.slug,
    { pmsCode: p.pmsCode, name: p.name, shortName: p.shortName, category: p.category, imagePath: p.imagePath, imageFit: p.imageFit, brandColor: p.brandColor, priceFrom: p.priceFrom, priceUnit: p.priceUnit, order: p.order },
    (l, ids) => ({ tag: p.tag[l], address: p.address[l], description: p.description[l], highlights: p.highlights.map((h, i) => ({ id: ids[i], icon: h.icon, text: h.text[l] })) }));
  propIds[p.slug] = r.id;
  if (r.created) made++;
}
for (const rt of ROOM_TYPES) {
  const exists = await payload.find({ collection: 'room-types', where: { and: [{ slug: { equals: rt.slug } }, { property: { equals: propIds[rt.property] } }] }, limit: 1 });
  if (exists.docs[0]) continue;
  const doc = await payload.create({ collection: 'room-types', locale: 'vi', data: { property: propIds[rt.property], slug: rt.slug, name: rt.name.vi, summary: rt.summary.vi, priceFrom: rt.priceFrom, maxGuests: rt.maxGuests, imagePath: rt.imagePath, order: rt.order } as never });
  for (const l of OTHER) await payload.update({ collection: 'room-types', id: doc.id, locale: l, data: { name: rt.name[l], summary: rt.summary[l] } as never });
  made++;
}
for (const t of TREATMENTS) {
  const r = await upsert('treatments', t.slug, { name: t.name, minutes: t.minutes, price: t.price, order: t.order }, (l) => ({ summary: t.summary[l] }));
  if (r.created) made++;
}
for (const pg of ALL_PAGES) {
  const r = await upsert('pages', pg.slug, { status: 'review' },
    (l, ids) => ({ title: pg.title[l], intro: pg.intro[l], sections: pg.sections.map((s, i) => ({ id: ids[i], heading: s.h[l], body: s.body[l] })) }));
  if (r.created) made++;
}
await payload.updateGlobal({ slug: 'site-settings', locale: 'vi', data: { officeAddress: COMPANY.office.vi, tagline: COMPANY.tagline.vi } as never });
for (const l of OTHER) await payload.updateGlobal({ slug: 'site-settings', locale: l, data: { officeAddress: COMPANY.office[l], tagline: COMPANY.tagline[l] } as never });

// Tài khoản quản trị CMS đầu tiên (chỉ khi đặt SITE_ADMIN_EMAIL + SITE_ADMIN_PASSWORD và chưa có ai)
const email = process.env.SITE_ADMIN_EMAIL, password = process.env.SITE_ADMIN_PASSWORD;
if (email && password && (await payload.count({ collection: 'users' })).totalDocs === 0) {
  await payload.create({ collection: 'users', data: { email, password } as never });
  console.log(`Đã tạo tài khoản quản trị CMS ${email}`);
}
console.log(`Xong: thêm ${made} bản ghi mới (bản đã có được giữ nguyên).`);
process.exit(0);
