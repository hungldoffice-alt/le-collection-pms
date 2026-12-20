import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCALE_LABEL, LOCALES } from '../lib/locales.ts';
import { COMING_SOON, ROOM_TYPES } from '../lib/content.ts';
import { u } from '../lib/ui-text.ts';

test('nút ngôn ngữ chỉ ghi mã 2 chữ: VI / EN / KO / ZH', () => {
  assert.deepEqual(LOCALES.map((l) => LOCALE_LABEL[l]), ['VI', 'EN', 'KO', 'ZH']);
});

test('Villa Jardin: tên hạng ghi rõ Phòng lẻ / Nguyên căn', () => {
  const vj = ROOM_TYPES.filter((r) => r.property === 'villa-jardin').map((r) => r.name.vi);
  assert.deepEqual(vj, ['Villa Jardin – Phòng lẻ', 'Villa Jardin – Nguyên căn']);
});

test('Le Lodge sắp ra mắt: có khối tư vấn đủ 4 ngôn ngữ', () => {
  assert.ok(COMING_SOON.includes('LE_LODGE'));
  for (const l of LOCALES) assert.ok(u(l, 'soon_title').length > 5);
});
