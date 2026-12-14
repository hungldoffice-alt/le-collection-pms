import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { PROPERTY_COOKIE } from '@/lib/property-pages';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/**
 * Bộ AI: gửi ảnh giấy tờ (multipart) tới API để AI đọc khi máy không đọc được QR / MRZ.
 * Không qua server action (giới hạn 1 MB). Trang web không giữ ảnh: chỉ chuyển tiếp rồi bỏ.
 */
export async function POST(req: Request) {
  const pid = new URL(req.url).searchParams.get('property') || (await cookies()).get(PROPERTY_COOKIE)?.value || '';
  if (!/^[A-Z0-9_]{2,40}$/.test(pid)) return Response.json({ message: 'Thiếu cơ sở' }, { status: 400 });
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/properties/${encodeURIComponent(pid)}/ai/ocr/identity-document`, {
    method: 'POST',
    body: await req.formData(),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) },
    cache: 'no-store',
  });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
