import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
const PROP = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * 13/12/2026: ảnh, video kiểm tra phòng / lỗi phòng (multipart) gửi thẳng tới API kèm token, từng tệp ngay khi chụp.
 * Không qua server action (giới hạn 1 MB); Caddy cho đường này tới 64 MB (video).
 */
export async function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  const property = q.get('property') ?? '';
  const roomId = q.get('roomId') ?? '';
  const kind = q.get('kind') === 'DEFECT' ? 'DEFECT' : 'CHECK';
  if (!PROP.test(property) || !ID.test(roomId)) return Response.json({ message: 'Thiếu cơ sở hoặc phòng' }, { status: 400 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${encodeURIComponent(property)}/hk/media?roomId=${roomId}&kind=${kind}`, {
    method: 'POST',
    body: await req.formData(),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) },
    cache: 'no-store',
  });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
