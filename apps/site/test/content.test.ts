import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { LOCALE_LABEL, LOCALES } from '../lib/locales.ts';
import { COMING_SOON, PROPERTIES, ROOM_TYPES } from '../lib/content.ts';
import { u } from '../lib/ui-text.ts';

test('nút ngôn ngữ chỉ ghi mã 2 chữ: VI / EN / KO / ZH', () => {
  assert.deepEqual(LOCALES.map((l) => LOCALE_LABEL[l]), ['VI', 'EN', 'KO', 'ZH']);
});

test('Villa Jardin: tên hạng ghi rõ Phòng lẻ / Nguyên căn', () => {
  const vj = ROOM_TYPES.filter((r) => r.property === 'villa-jardin').map((r) => r.name.vi);
  assert.deepEqual(vj, ['Villa Jardin – Phòng lẻ', 'Villa Jardin – Nguyên căn']);
});

test('Le Lodge đang mở bán: đủ 5 hạng phòng có ảnh, giá, số khách; giá "từ" của cơ sở bằng hạng rẻ nhất', () => {
  assert.ok(!COMING_SOON.includes('LE_LODGE'));
  const lodge = ROOM_TYPES.filter((r) => r.property === 'le-lodge');
  assert.equal(lodge.length, 5);
  for (const r of lodge) {
    assert.ok(r.maxGuests && r.priceFrom > 0);
    assert.ok(existsSync(new URL(`../public${r.imagePath}`, import.meta.url)), r.slug);
    for (const l of LOCALES) assert.ok(r.summary[l].length > 5);
  }
  assert.equal(PROPERTIES.find((p) => p.slug === 'le-lodge')?.priceFrom, Math.min(...lodge.map((r) => r.priceFrom)));
});

test('khối sắp ra mắt vẫn đủ 4 ngôn ngữ cho cơ sở mở sau', () => {
  for (const l of LOCALES) assert.ok(u(l, 'soon_title').length > 5);
});
