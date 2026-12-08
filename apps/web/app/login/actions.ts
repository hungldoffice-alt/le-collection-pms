'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL } from '@/lib/api';
import { TOKEN_COOKIE } from '@/lib/server-api';

export async function loginAction(_: { error?: string } | undefined, form: FormData): Promise<{ error?: string }> {
  const r = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: String(form.get('username') ?? ''), password: String(form.get('password') ?? '') }),
    cache: 'no-store',
  }).catch(() => null);
  if (!r) return { error: 'Không kết nối được máy chủ API' };
  if (!r.ok) return { error: (await r.json().catch(() => ({})))?.message ?? 'Đăng nhập thất bại' };
  const { accessToken, user } = (await r.json()) as { accessToken: string; user: { fullName: string } };
  const opts = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : process.env.NODE_ENV === 'production', path: '/', maxAge: 12 * 3600 };
  cookies().set(TOKEN_COOKIE, accessToken, opts);
  cookies().set('lc_user', user.fullName, { ...opts, httpOnly: false });
  const next = String(form.get('next') ?? '/');
  redirect(next.startsWith('/') && !next.startsWith('//') ? next : '/');
}

export async function logoutAction() {
  cookies().delete(TOKEN_COOKIE);
  cookies().delete('lc_user');
  redirect('/login');
}
