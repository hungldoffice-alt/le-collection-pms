import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
const STAGES = ['FOUND', 'SEALED', 'RELEASE', 'SHIPPING', 'DISPOSAL'];
const auth = async () => {
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) };
};

/** Phase 149: mở ảnh đồ thất lạc (ảnh niêm phong, máy chủ ghi nhật ký mỗi lần mở và kiểm toàn vẹn) */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get('id') ?? '';
  const media = q.get('media') ?? '';
  if (!ID.test(id) || !ID.test(media)) return Response.json({ message: 'Thiếu ảnh' }, { status: 400 });
  const r = await fetch(`${API_URL}/lost-items/${id}/photos/${media}`, { headers: await auth(), cache: 'no-store' });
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

/** Tải ảnh (multipart) tới API theo bước giao nhận; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get('id') ?? '';
  const stage = q.get('stage') ?? '';
  if (!ID.test(id) || !STAGES.includes(stage)) return Response.json({ message: 'Thiếu đồ hoặc bước chụp' }, { status: 400 });
  const r = await fetch(`${API_URL}/lost-items/${id}/photos?stage=${stage}`, { method: 'POST', body: await req.formData(), headers: await auth(), cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
