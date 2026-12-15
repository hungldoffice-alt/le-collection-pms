import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTripLink } from '../lib/trip-link.ts';

const PMS = 'https://pms.lecollection.vn';

test('nhận đường dẫn nhận phòng, phòng, thanh toán, góp ý của PMS', () => {
  assert.deepEqual(parseTripLink('https://pms.lecollection.vn/checkin/abcDEF123_-x', PMS), { kind: 'checkin', url: 'https://pms.lecollection.vn/checkin/abcDEF123_-x' });
  assert.equal(parseTripLink('https://pms.lecollection.vn/stay/abcdefgh12/', PMS)?.kind, 'stay');
  assert.equal(parseTripLink('https://pms.lecollection.vn/pay/PAY12345678?x=1#y', PMS)?.url, 'https://pms.lecollection.vn/pay/PAY12345678');
  assert.equal(parseTripLink('https://pms.lecollection.vn/survey/abcdefgh12', PMS)?.kind, 'survey');
});

test('từ chối nguồn lạ, đường dẫn khác, mã quá ngắn, có tài khoản', () => {
  assert.equal(parseTripLink('https://evil.example/checkin/abcdefgh12', PMS), null);
  assert.equal(parseTripLink('https://pms.lecollection.vn/admin/abcdefgh12', PMS), null);
  assert.equal(parseTripLink('https://pms.lecollection.vn/checkin/abc', PMS), null);
  assert.equal(parseTripLink('https://a:b@pms.lecollection.vn/checkin/abcdefgh12', PMS), null);
  assert.equal(parseTripLink('javascript:alert(1)', PMS), null);
  assert.equal(parseTripLink('không phải link', PMS), null);
});

test('chưa cấu hình PMS: chỉ nhận https', () => {
  assert.equal(parseTripLink('http://x.vn/stay/abcdefgh12', ''), null);
  assert.equal(parseTripLink('https://x.vn/stay/abcdefgh12', '')?.kind, 'stay');
});
