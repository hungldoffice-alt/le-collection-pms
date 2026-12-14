import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const LEVELS = ['chain', 'entity', 'property', 'center', 'channel'];
const SAFE = /^[A-Za-z0-9_-]{1,60}$/;
/** Phase 128: tải bảng điều hành nhiều chiều (Excel / CSV) qua máy chủ web để gắn token đăng nhập */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const level = u.searchParams.get('level') ?? '';
  const from = u.searchParams.get('from') ?? '';
  const to = u.searchParams.get('to') ?? '';
  if (!LEVELS.includes(level) || !ISO.test(from) || !ISO.test(to)) return Response.json({ message: 'Thiếu cấp xem hoặc khoảng ngày' }, { status: 400 });
  const q = new URLSearchParams({ level, from, to, format: u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx' });
  for (const k of ['entityId', 'propertyId', 'center']) {
    const v = u.searchParams.get(k);
    if (v && SAFE.test(v)) q.set(k, v);
  }
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/bi/explorer/export?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
