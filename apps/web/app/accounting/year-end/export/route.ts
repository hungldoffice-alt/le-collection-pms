import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Phase 136: tải bảng số dư đầu năm đã chốt (Excel / CSV nhập MISA) qua máy chủ web để gắn token đăng nhập */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const year = u.searchParams.get('year') ?? '';
  if (!/^\d{4}$/.test(year)) return Response.json({ message: 'Thiếu năm' }, { status: 400 });
  const format = u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx';
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/accounting/fiscal-years/${year}/opening-balances/export?format=${format}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
