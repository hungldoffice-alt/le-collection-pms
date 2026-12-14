import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Tải bảng kê hoá đơn bán ra qua máy chủ web để gắn token đăng nhập. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const pid = u.searchParams.get('property') ?? '';
  const from = u.searchParams.get('from') ?? '';
  const to = u.searchParams.get('to') ?? '';
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${encodeURIComponent(pid)}/einvoices.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${u.searchParams.get('format') === 'xlsx' ? '&format=xlsx' : ''}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'text/csv', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
