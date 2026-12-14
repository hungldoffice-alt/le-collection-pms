import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PID = /^[A-Z0-9_]{2,40}$/;
/** Phase 148: tải bảng lợi nhuận góp theo phân khúc (Excel) qua máy chủ web để gắn token đăng nhập */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const from = u.searchParams.get('from') ?? '';
  const to = u.searchParams.get('to') ?? '';
  const property = u.searchParams.get('property') ?? 'ALL';
  if (!DAY.test(from) || !DAY.test(to) || (property !== 'ALL' && !PID.test(property))) return Response.json({ message: 'Thiếu kỳ báo cáo hoặc cơ sở' }, { status: 400 });
  const q = new URLSearchParams({ from, to, format: u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx' });
  const path = property === 'ALL' ? '/segment-margin/export' : `/properties/${property}/segment-margin/export`;
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}${path}?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
