import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UI_TEXT, u } from '../lib/ui-text.ts';

test('mọi khoá chữ giao diện đủ 4 ngôn ngữ, không để trống', () => {
  for (const [k, v] of Object.entries(UI_TEXT)) for (const l of ['vi', 'en', 'ko', 'zh'] as const) assert.ok((v as Record<string, string>)[l]?.trim(), `${k}.${l}`);
});

test('thay biến {n}', () => {
  assert.equal(u('vi', 'minutes', { n: 60 }), '60 phút');
  assert.equal(u('en', 'guests_max', { n: 4 }), 'Up to 4 guests');
});

test('không dùng lời hứa bị cấm (giá tốt nhất, miễn phí đưa đón)', () => {
  const all = JSON.stringify(UI_TEXT).toLowerCase();
  for (const bad of ['giá tốt nhất', 'best price', 'miễn phí đưa đón', 'free airport']) assert.ok(!all.includes(bad), bad);
});

test('chữ trang chủ không có cam kết giá tốt nhất / ngang giá OTA', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../lib/i18n.ts', import.meta.url), 'utf8').toLowerCase();
  for (const bad of ['giá tốt nhất', 'best rate', 'best price', '최저가', 'never higher', 'không cao hơn']) assert.ok(!src.includes(bad), bad);
});
