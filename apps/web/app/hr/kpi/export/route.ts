import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Tải bảng KPI (Excel / CSV) qua máy chủ web để gắn token đăng nhập */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const pid = sp.get('p') ?? '', month = sp.get('month') ?? '', format = sp.get('format') === 'csv' ? 'csv' : 'xlsx';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(pid) || !/^\d{4}-\d{2}$/.test(month)) return new Response('Thiếu tham số', { status: 400 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${pid}/kpi/export?month=${month}&format=${format}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'text/csv', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
