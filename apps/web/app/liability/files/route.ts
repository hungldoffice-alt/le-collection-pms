import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
/** Phase 133: tải tệp đính kèm hồ sơ sự cố (multipart) tới API kèm token; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get('id') ?? '';
  if (!ID.test(id)) return Response.json({ message: 'Thiếu hồ sơ' }, { status: 400 });
  const label = (q.get('label') ?? '').slice(0, 120);
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/liability-incidents/${id}/files${label ? `?label=${encodeURIComponent(label)}` : ''}`, { method: 'POST', body: await req.formData(), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
