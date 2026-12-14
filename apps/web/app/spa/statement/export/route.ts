import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const PID = /^[A-Za-z0-9_-]{2,40}$/;
const UUID = /^[0-9a-f-]{36}$/i;
/** Phase 125: tải bảng kê hoa hồng và tip kỹ thuật viên spa (Excel / CSV) qua máy chủ web để gắn token đăng nhập */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const pid = u.searchParams.get('property') ?? '';
  const from = u.searchParams.get('from') ?? '';
  const to = u.searchParams.get('to') ?? '';
  const therapistId = u.searchParams.get('therapistId') ?? '';
  if (!PID.test(pid) || !ISO.test(from) || !ISO.test(to) || (therapistId && !UUID.test(therapistId))) return Response.json({ message: 'Thiếu cơ sở hoặc khoảng ngày' }, { status: 400 });
  const q = new URLSearchParams({ from, to, format: u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx', ...(therapistId ? { therapistId } : {}) });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${pid}/spa/therapist-statement/export?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
