import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
/** Phase 85: tải bản scan biên bản nghiệm thu (multipart) tới API kèm token; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  const pid = q.get('p') ?? '', id = q.get('id') ?? '', mid = q.get('mid') ?? '';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(pid) || !ID.test(id) || !ID.test(mid)) return Response.json({ message: 'Thiếu thông tin mốc' }, { status: 400 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${pid}/capex/${id}/milestones/${mid}/certificate`, { method: 'POST', body: await req.formData(), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
