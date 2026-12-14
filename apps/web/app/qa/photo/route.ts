import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const PID = /^[A-Z0-9_]{2,40}$/;
/** Phase 119: ảnh kiểm định / ảnh sau khắc phục (multipart) gửi thẳng tới API kèm token; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const pid = new URL(req.url).searchParams.get('p') ?? '';
  if (!PID.test(pid)) return Response.json({ message: 'Thiếu cơ sở' }, { status: 400 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${pid}/qa/photos`, { method: 'POST', body: await req.formData(), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
