import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Kiểm vé đăng nhập một lần do PMS ký (apps/api/src/website/sso-token.ts): <dữ liệu base64url>.<HMAC-SHA256 base64url>,
 * khoá WEBSITE_SSO_SECRET dùng chung, sống 60 giây, mỗi vé (jti) chỉ dùng một lần.
 */
export type SsoClaims = { v: 1; sub: string; username: string; name: string; approve: boolean; iat: number; exp: number; jti: string };

export const ssoSecret = () => {
  const s = process.env.WEBSITE_SSO_SECRET ?? '';
  return s.length >= 32 ? s : null;
};

export function verifySsoToken(secret: string, token: string, now = Date.now()): SsoClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, sig] = parts;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let c: SsoClaims;
  try { c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SsoClaims; } catch { return null; }
  const t = Math.floor(now / 1000);
  if (c.v !== 1 || typeof c.sub !== 'string' || !c.sub || typeof c.jti !== 'string') return null;
  // Lệch đồng hồ giữa hai máy tối đa 30 giây
  if (!(c.exp >= t) || !(c.iat <= t + 30) || c.exp - c.iat > 120) return null;
  return c;
}

/** Vé đã dùng (giữ tới khi hết hạn). Một tiến trình website; khởi động lại thì vé cũ cũng đã hết hạn sau 60 giây. */
const used = new Map<string, number>();
export function consumeJti(jti: string, exp: number, now = Date.now()): boolean {
  const t = Math.floor(now / 1000);
  for (const [k, e] of used) if (e < t) used.delete(k);
  if (used.has(jti)) return false;
  used.set(jti, exp);
  return true;
}
