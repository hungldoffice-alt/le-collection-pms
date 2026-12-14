import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Tải bảng chi phí hạ tầng theo cơ sở (Excel / CSV) qua máy chủ web để gắn token đăng nhập. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const q = new URLSearchParams();
  const month = u.searchParams.get('month');
  const format = u.searchParams.get('format');
  if (month && /^\d{4}-\d{2}$/.test(month)) q.set('month', month);
  if (format === 'xlsx' || format === 'csv') q.set('format', format);
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/finops/export?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
