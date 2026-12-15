import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { consumeJti, verifySsoToken } from '../lib/sso.ts';
// Vé do PMS ký (apps/api) phải được website đọc được: kiểm hai đầu cùng định dạng
import { signSsoToken } from '../../api/src/website/sso-token.ts';

const SECRET = 'k'.repeat(40);
const who = { sub: 'u1', username: 'hung', name: 'Hùng', approve: true };

test('vé PMS ký được website chấp nhận, giữ quyền duyệt', () => {
  const c = verifySsoToken(SECRET, signSsoToken(SECRET, who));
  assert.equal(c?.sub, 'u1');
  assert.equal(c?.approve, true);
  assert.equal(c!.exp - c!.iat, 60);
});

test('từ chối vé sai khoá, bị sửa, hết hạn, sai định dạng', () => {
  const t = signSsoToken(SECRET, who);
  assert.equal(verifySsoToken('x'.repeat(40), t), null);
  const [body, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), sub: 'admin' })).toString('base64url');
  assert.equal(verifySsoToken(SECRET, `${forged}.${sig}`), null);
  assert.equal(verifySsoToken(SECRET, t, Date.now() + 61_000), null);
  assert.equal(verifySsoToken(SECRET, 'abc'), null);
  assert.equal(verifySsoToken(SECRET, `${t}.x`), null);
  // vé ký đúng khoá nhưng hạn quá dài (không phải PMS ký) cũng bị từ chối
  const now = Math.floor(Date.now() / 1000);
  const long = Buffer.from(JSON.stringify({ v: 1, ...who, iat: now, exp: now + 3600, jti: 'j' })).toString('base64url');
  assert.equal(verifySsoToken(SECRET, `${long}.${createHmac('sha256', SECRET).update(long).digest('base64url')}`), null);
});

test('mỗi vé chỉ dùng một lần', () => {
  const exp = Math.floor(Date.now() / 1000) + 60;
  assert.equal(consumeJti('a1', exp), true);
  assert.equal(consumeJti('a1', exp), false);
  assert.equal(consumeJti('a2', exp), true);
});
