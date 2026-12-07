import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL } from './api';

export const TOKEN_COOKIE = 'lc_token';

/** Gọi API từ server component / server action, tự gắn token trong cookie httpOnly. Hết phiên thì về trang đăng nhập. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = cookies().get(TOKEN_COOKIE)?.value;
  const r = await fetch(API_URL + path, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers ?? {}) },
  });
  if (r.status === 401 && token) redirect('/login?expired=1');
  if (!r.ok) throw new ApiError(r.status, (await r.json().catch(() => ({})))?.message ?? `Lỗi ${r.status}`);
  return r.json() as Promise<T>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
