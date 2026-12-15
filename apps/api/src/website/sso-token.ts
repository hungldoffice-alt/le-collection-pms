import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Vé đăng nhập một lần từ PMS sang trang quản trị website (apps/site, Payload CMS).
 * Dạng <dữ liệu base64url>.<HMAC-SHA256 base64url>, ký bằng WEBSITE_SSO_SECRET dùng chung giữa api và site.
 * Vé sống 60 giây và chỉ dùng một lần (site nhớ jti). apps/site/lib/sso.ts kiểm vé theo đúng định dạng này.
 */
export type SsoClaims = { v: 1; sub: string; username: string; name: string; approve: boolean; iat: number; exp: number; jti: string };

export const SSO_TTL_SECONDS = 60;
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export function signSsoToken(secret: string, c: Omit<SsoClaims, 'v' | 'iat' | 'exp' | 'jti'>, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const body = b64(JSON.stringify({ v: 1, ...c, iat, exp: iat + SSO_TTL_SECONDS, jti: randomUUID() } satisfies SsoClaims));
  return `${body}.${b64(createHmac('sha256', secret).update(body).digest())}`;
}

/** Dùng trong kiểm thử (bản kiểm chính thức nằm ở apps/site/lib/sso.ts) */
export function verifySsoToken(secret: string, token: string, now = Date.now()): SsoClaims | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SsoClaims;
  return c.v === 1 && c.exp >= Math.floor(now / 1000) ? c : null;
}

/** Khoá ký phải đủ dài; thiếu thì tính năng tắt (không ký bằng khoá yếu). */
export const ssoSecret = () => {
  const s = process.env.WEBSITE_SSO_SECRET ?? '';
  return s.length >= 32 ? s : null;
};
/** Địa chỉ website (trang quản trị ở <địa chỉ>/admin). Mặc định theo SITE_URL của website. */
export const websiteUrl = () => (process.env.WEBSITE_ADMIN_URL || process.env.SITE_URL || '').replace(/\/$/, '');
