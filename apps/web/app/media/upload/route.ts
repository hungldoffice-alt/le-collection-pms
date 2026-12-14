import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Phase 82: chuyển tệp tải lên (multipart) tới API kèm token. Không qua server action vì giới hạn 1 MB của server action. */
export async function POST(req: Request) {
  const pid = new URL(req.url).searchParams.get('p') ?? '';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(pid)) return Response.json({ message: 'Thiếu cơ sở' }, { status: 400 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${pid}/media`, { method: 'POST', body: await req.formData(), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
