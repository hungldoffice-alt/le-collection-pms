import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const auth = async () => {
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) };
};

/** Phase 175: tải ảnh hàng hỏng, ướt khi dỡ lô hàng ra đảo (multipart) tới API; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const pid = new URL(req.url).searchParams.get('property') ?? '';
  if (!/^[A-Z0-9_]{2,40}$/.test(pid)) return Response.json({ message: 'Thiếu cơ sở' }, { status: 400 });
  const r = await fetch(`${API_URL}/properties/${encodeURIComponent(pid)}/freight/photo`, { method: 'POST', body: await req.formData(), headers: await auth(), cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
