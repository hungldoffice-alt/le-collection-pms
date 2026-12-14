'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

export async function loginAction(_: { error?: string; mfaToken?: string } | undefined, form: FormData): Promise<{ error?: string; mfaToken?: string }> {
  const mfaToken = String(form.get('mfaToken') ?? '');
  // Phase 64: bước 2 khi đã bật xác thực 2 lớp
  const r = await fetch(`${API_URL}/auth/${mfaToken ? 'login/mfa' : 'login'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await fwdHeaders()) },
    body: JSON.stringify(mfaToken ? { mfaToken, code: String(form.get('code') ?? '') } : { username: String(form.get('username') ?? ''), password: String(form.get('password') ?? '') }),
    cache: 'no-store',
  }).catch(() => null);
  if (!r) return { error: 'Không kết nối được máy chủ API', mfaToken: mfaToken || undefined };
  if (!r.ok) {
    const message = (await r.json().catch(() => ({})))?.message ?? 'Đăng nhập thất bại';
    // vé chờ mã hết hạn thì quay về nhập mật khẩu
    return { error: message, mfaToken: mfaToken && !/hết hạn/.test(message) ? mfaToken : undefined };
  }
  const data = (await r.json()) as { accessToken: string; user: { fullName: string } } | { mfaRequired: true; mfaToken: string };
  if ('mfaRequired' in data) return { mfaToken: data.mfaToken };
  const { accessToken, user } = data;
  const opts = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : process.env.NODE_ENV === 'production', path: '/', maxAge: 12 * 3600 };
  (await cookies()).set(TOKEN_COOKIE, accessToken, opts);
  (await cookies()).set('lc_user', user.fullName, { ...opts, httpOnly: false });
  const next = String(form.get('next') ?? '/');
  redirect(next.startsWith('/') && !next.startsWith('//') ? next : '/');
}

/** Sau khi bật / tắt 2 lớp API trả token mới (các phiên cũ hết hiệu lực): thay cookie */
export async function replaceToken(accessToken: string) {
  const opts = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : process.env.NODE_ENV === 'production', path: '/', maxAge: 12 * 3600 };
  (await cookies()).set(TOKEN_COOKIE, accessToken, opts);
}

export async function logoutAction() {
  (await cookies()).delete(TOKEN_COOKIE);
  (await cookies()).delete('lc_user');
  redirect('/login');
}
