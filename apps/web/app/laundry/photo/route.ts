import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
const auth = async () => {
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) };
};

/** Phase 154: xem ảnh món đồ trước giặt / chữ ký nhận của khách sỉ (tệp niêm phong) */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get('id') ?? '';
  const media = q.get('media') ?? '';
  if (!ID.test(id) || !ID.test(media)) return Response.json({ message: 'Thiếu ảnh' }, { status: 400 });
  const r = await fetch(`${API_URL}/laundry/orders/${id}/files/${media}`, { headers: await auth(), cache: 'no-store' });
  return new Response(r.body, {
    status: r.status,
    headers: {
      'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
    },
  });
}

/** Tải ảnh tình trạng món đồ trước giặt (multipart) tới API; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get('id') ?? '';
  const item = q.get('item') ?? '';
  if (!ID.test(id) || !ID.test(item)) return Response.json({ message: 'Thiếu phiếu hoặc món' }, { status: 400 });
  const r = await fetch(`${API_URL}/laundry/orders/${id}/items/${item}/photo`, { method: 'POST', body: await req.formData(), headers: await auth(), cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
