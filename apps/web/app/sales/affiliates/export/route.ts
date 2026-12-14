import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const PID = /^[A-Z0-9_]{2,40}$/;
/** Phase 134: tải sổ khấu trừ thuế TNCN theo tháng (Excel / CSV, mã số thuế đầy đủ để lập 05/KK-TNCN) qua máy chủ web */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const month = u.searchParams.get('month') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return Response.json({ message: 'Thiếu tháng' }, { status: 400 });
  const q = new URLSearchParams({ month, format: u.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx' });
  const pid = u.searchParams.get('property') ?? '';
  if (PID.test(pid)) q.set('propertyId', pid);
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/pit-withholdings/export?${q}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
