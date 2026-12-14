import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
/** Phase 90: ảnh hư hỏng khi kiểm phòng trả (multipart) gửi thẳng tới API kèm token; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const id = new URL(req.url).searchParams.get('r') ?? '';
  if (!ID.test(id)) return Response.json({ message: 'Thiếu đặt phòng' }, { status: 400 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/reservations/${id}/departure-check/photo`, { method: 'POST', body: await req.formData(), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
