import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ORG = /^(default|[0-9a-f-]{36})$/i;
/** Phase 122: tải Bảng kê 02/TNDN (Excel / CSV) qua máy chủ web để gắn token đăng nhập */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const month = u.searchParams.get('month') ?? '';
  const org = u.searchParams.get('org') ?? 'default';
  if (!MONTH.test(month) || !ORG.test(org)) return Response.json({ message: 'Thiếu tháng hoặc pháp nhân' }, { status: 400 });
  const q = new URLSearchParams({ month, org, format: u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx' });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/local-purchases/tndn/export?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
