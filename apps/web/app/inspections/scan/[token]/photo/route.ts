import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Phase 83: ảnh chụp tại điểm kiểm tra, chuyển tới API kèm token (máy chủ đóng dấu thời gian) */
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(params.token)) return Response.json({ message: 'Mã QR không hợp lệ' }, { status: 404 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/inspections/scan/${params.token}/photo`, { method: 'POST', body: await req.formData(), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
