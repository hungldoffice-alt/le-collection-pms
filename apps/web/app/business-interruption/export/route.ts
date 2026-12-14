import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const PID = /^[A-Z0-9_]{2,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
/** Phase 120: tải báo cáo thiệt hại gián đoạn kinh doanh (Excel / CSV) qua máy chủ web để gắn token đăng nhập */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const pid = u.searchParams.get('property') ?? '';
  if (!PID.test(pid)) return Response.json({ message: 'Thiếu cơ sở' }, { status: 400 });
  const q = new URLSearchParams();
  const ev = u.searchParams.get('eventId') ?? '';
  const from = u.searchParams.get('from') ?? '';
  const to = u.searchParams.get('to') ?? '';
  if (UUID.test(ev)) q.set('eventId', ev);
  if (DATE.test(from)) q.set('from', from);
  if (DATE.test(to)) q.set('to', to);
  q.set('format', u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx');
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${pid}/business-interruption/export?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
