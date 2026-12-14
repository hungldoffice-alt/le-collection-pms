import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Phase 82: xem ảnh trong kho (kể cả ảnh chưa duyệt, ảnh kiểm tra) cho nhân viên đã đăng nhập */
export async function GET(req: Request, props: { params: Promise<{ pid: string; id: string }> }) {
  const params = await props.params;
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(params.pid) || !/^[0-9a-f-]{36}$/.test(params.id)) return new Response('Không tìm thấy', { status: 404 });
  const thumb = new URL(req.url).searchParams.get('thumb') === '1' ? '?thumb=1' : '';
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${params.pid}/media/${params.id}/file${thumb}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  const h = new Headers();
  for (const k of ['content-type', 'content-disposition', 'cache-control', 'etag', 'x-content-type-options', 'content-security-policy']) {
    const v = r.headers.get(k);
    if (v) h.set(k, v);
  }
  return new Response(r.body, { status: r.status, headers: h });
}
