import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Tải file khai báo lưu trú qua máy chủ web để gắn token đăng nhập. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const pid = u.searchParams.get('property') ?? '';
  const qs = new URLSearchParams({ date: u.searchParams.get('date') ?? '', kind: u.searchParams.get('kind') ?? 'VN', pending: u.searchParams.get('pending') ?? '0' });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${encodeURIComponent(pid)}/residence.csv?${qs}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'text/csv', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
