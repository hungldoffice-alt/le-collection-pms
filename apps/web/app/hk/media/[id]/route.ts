import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
const PROP = /^[A-Za-z0-9_-]{1,40}$/;
const PASS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-disposition', 'x-content-type-options', 'content-security-policy'];

/** 13/12/2026: mở ảnh / phát video kiểm tra phòng (niêm phong) qua trang, chuyển tiếp Range để video tua được trên iPhone */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const q = new URL(req.url).searchParams;
  const property = q.get('property') ?? '';
  if (!ID.test(params.id) || !PROP.test(property)) return new Response('Không tìm thấy', { status: 404 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const range = req.headers.get('range');
  const r = await fetch(`${API_URL}/properties/${encodeURIComponent(property)}/hk/media/${params.id}${q.get('thumb') === '1' ? '?thumb=1' : ''}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(range ? { Range: range } : {}), ...(await fwdHeaders()) },
    cache: 'no-store',
  });
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  for (const h of PASS) {
    const v = r.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(r.body, { status: r.status, headers });
}
