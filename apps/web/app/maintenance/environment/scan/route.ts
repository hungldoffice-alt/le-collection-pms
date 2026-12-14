import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
const auth = async () => {
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) };
};

/** Phase 137: mở bản scan chứng từ chất thải nguy hại (máy chủ ghi nhật ký mỗi lần mở, kiểm toàn vẹn) */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!ID.test(id)) return Response.json({ message: 'Thiếu chứng từ' }, { status: 400 });
  const r = await fetch(`${API_URL}/hazardous-waste/${id}/scan`, { headers: await auth(), cache: 'no-store' });
  return new Response(r.body, {
    status: r.status,
    headers: {
      'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition': r.headers.get('content-disposition') ?? 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
    },
  });
}

/** Tải bản scan (multipart) tới API; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!ID.test(id)) return Response.json({ message: 'Thiếu chứng từ' }, { status: 400 });
  const r = await fetch(`${API_URL}/hazardous-waste/${id}/scan`, { method: 'POST', body: await req.formData(), headers: await auth(), cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
