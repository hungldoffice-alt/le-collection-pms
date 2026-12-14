import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingUrl, formatDate, formatVnd } from '../lib/format.ts';

test('tiền VND theo quy chuẩn thương hiệu', () => {
  assert.equal(formatVnd(1250000, 'vi'), '1.250.000 ₫');
  assert.equal(formatVnd(1250000, 'en'), '1,250,000 VND');
  assert.equal(formatVnd(1250000, 'ko'), '1,250,000 VND');
});

test('ngày theo quy chuẩn', () => {
  assert.equal(formatDate('2026-12-11', 'vi'), '11/12/2026');
  assert.equal(formatDate('2026-12-11', 'en'), '11 Dec 2026');
});

test('đường dẫn đặt phòng PMS mang mã cơ sở và ngôn ngữ', () => {
  process.env.NEXT_PUBLIC_PMS_URL = 'https://pms.lecollection.vn/';
  const u = new URL(bookingUrl({ locale: 'en', property: 'LE_GARDEN', source: 'card' }));
  assert.equal(u.origin + u.pathname, 'https://pms.lecollection.vn/book');
  assert.equal(u.searchParams.get('property'), 'LE_GARDEN');
  assert.equal(u.searchParams.get('utm_source'), 'website');
  assert.equal(u.searchParams.get('utm_medium'), 'card');
  assert.equal(u.searchParams.get('lang'), 'en');
});
