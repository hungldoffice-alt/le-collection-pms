import { randomBytes } from 'node:crypto';
import { getPayload } from 'payload';
import { generatePayloadCookie } from 'payload/shared';
import config from '@payload-config';
import { consumeJti, ssoSecret, verifySsoToken } from '@/lib/sso';

export const dynamic = 'force-dynamic';

const page = (msg: string, status: number) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>Website · Le Collection</title><body style="font-family:sans-serif;padding:2rem;color:#1E293B"><h1 style="font-size:1.2rem">Không vào được trang quản trị website</h1><p>${msg}</p><p>Mở lại từ module Website trong PMS.</p></body>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

/**
 * Vào trang quản trị từ module Website của PMS: kiểm vé một lần, tạo hoặc cập nhật tài khoản theo tài khoản PMS,
 * đặt mật khẩu ngẫu nhiên mới (không ai biết, chỉ để Payload tạo phiên chuẩn), đăng nhập rồi chuyển vào /admin.
 */
export async function GET(req: Request) {
  const secret = ssoSecret();
  if (!secret) return page('Website chưa bật đăng nhập chung với PMS (thiếu WEBSITE_SSO_SECRET).', 503);
  const token = new URL(req.url).searchParams.get('token') ?? '';
  const c = verifySsoToken(secret, token);
  if (!c) return page('Liên kết đã hết hạn hoặc không hợp lệ.', 401);
  if (!consumeJti(c.jti, c.exp)) return page('Liên kết này đã được dùng.', 401);

  const payload = await getPayload({ config });
  const email = `pms-${c.sub}@sso.lecollection.vn`.toLowerCase();
  const password = randomBytes(32).toString('base64url');
  const data = { name: c.name || c.username, pmsUserId: c.sub, pmsUsername: c.username, canApprove: !!c.approve, password };
  const found = await payload.find({ collection: 'users', where: { pmsUserId: { equals: c.sub } }, limit: 1, depth: 0, overrideAccess: true });
  if (found.docs[0]) {
    await payload.update({ collection: 'users', id: found.docs[0].id, data: { ...data, loginAttempts: 0, lockUntil: null }, overrideAccess: true });
  } else {
    await payload.create({ collection: 'users', data: { ...data, email }, overrideAccess: true });
  }
  const login = await payload.login({ collection: 'users', data: { email: found.docs[0]?.email ?? email, password }, overrideAccess: true });
  if (!login.token) return page('Không tạo được phiên đăng nhập.', 500);
  const cookie = generatePayloadCookie({ collectionAuthConfig: payload.collections.users.config.auth, cookiePrefix: payload.config.cookiePrefix, token: login.token });
  return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': cookie, 'cache-control': 'no-store' } });
}
