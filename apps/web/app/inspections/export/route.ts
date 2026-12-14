import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Phase 83: tải nhật ký kiểm tra (Excel / CSV) kèm token */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const pid = u.searchParams.get('p') ?? '';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(pid)) return new Response('Thiếu cơ sở', { status: 400 });
  const q = new URLSearchParams({ format: u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx' });
  for (const k of ['from', 'to']) if (/^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get(k) ?? '')) q.set(k, u.searchParams.get(k)!);
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${pid}/inspections/logs?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'text/csv', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
