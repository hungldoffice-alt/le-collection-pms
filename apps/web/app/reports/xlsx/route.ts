import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Tải báo cáo Excel qua máy chủ web để gắn token đăng nhập. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const key = u.searchParams.get('key') ?? '';
  if (!/^[a-z-]{2,40}$/.test(key)) return new Response('Báo cáo không hợp lệ', { status: 400 });
  const q = new URLSearchParams();
  for (const k of ['propertyId', 'date', 'from', 'to', 'asOf']) {
    const v = u.searchParams.get(k);
    if (v) q.set(k, v);
  }
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/reports/${key}/xlsx?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
