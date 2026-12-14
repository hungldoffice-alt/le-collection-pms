import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { API_URL } from './api';

export const TOKEN_COOKIE = 'lc_token';
export const DEVICE_COOKIE = 'lc_did';

/** Gọi API từ server component / server action, tự gắn token trong cookie httpOnly. Hết phiên thì về trang đăng nhập. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(API_URL + path, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()), ...(init?.headers ?? {}) },
  });
  if (r.status === 401 && token) redirect('/login?expired=1');
  // Phase 64: vai trò bắt buộc xác thực 2 lớp chưa bật: đưa tới trang bật
  if (r.status === 403 && token) {
    const body = await r.clone().json().catch(() => ({}));
    if (typeof body?.message === 'string' && body.message.startsWith('MFA_REQUIRED')) redirect('/me/security?required=1');
  }
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new ApiError(r.status, body?.message ?? `Lỗi ${r.status}`, typeof body?.code === 'string' ? body.code : undefined);
  }
  // API trả null (ví dụ chưa có thông tin công ty) thành thân rỗng: coi là null thay vì lỗi đọc JSON
  const text = await r.text();
  return (text ? JSON.parse(text) : null) as T;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** mã lỗi máy chủ trả kèm (vd PRECLEAN_CHECK_REQUIRED) để trang mở đúng bước tiếp theo */
    public code?: string,
  ) {
    super(message);
  }
}

/**
 * Phase 64: chuyển IP thật của người dùng (Caddy đặt X-Forwarded-For) sang API để giới hạn thu chi theo mạng nội bộ cơ sở.
 * API phải chạy với TRUST_PROXY=1 để tin đúng một chặng (máy web / Caddy).
 */
export async function fwdHeaders(): Promise<Record<string, string>> {
  try {
    const h = (await headers());
    const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || '';
    // Phase 70: mã thiết bị (cookie lc_did do middleware đặt) để API ghi phiên đăng nhập theo máy
    const did = (await cookies()).get(DEVICE_COOKIE)?.value ?? '';
    return { ...(ip ? { 'X-Forwarded-For': ip } : {}), ...(/^[A-Za-z0-9_-]{8,64}$/.test(did) ? { 'X-Device-Id': did } : {}) };
  } catch {
    return {};
  }
}
