import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const PID = /^[A-Z0-9_]{2,40}$/;
/** Phase 137: tải sổ nhật ký vận hành trạm nước thải theo tháng (Excel / CSV) */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const month = u.searchParams.get('month') ?? '';
  const pid = u.searchParams.get('property') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month) || !PID.test(pid)) return Response.json({ message: 'Thiếu tháng hoặc cơ sở' }, { status: 400 });
  const q = new URLSearchParams({ month, format: u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx' });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${pid}/wastewater-logs/export?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
