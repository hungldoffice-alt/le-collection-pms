import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Tải toàn bộ dữ liệu của một khách (yêu cầu truy cập dữ liệu) dạng JSON. */
export async function GET(_: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/privacy/guests/${encodeURIComponent(params.id)}/export`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  const body = await r.text();
  return new Response(r.ok ? JSON.stringify(JSON.parse(body), null, 2) : body, { status: r.status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...(r.ok ? { 'Content-Disposition': `attachment; filename="du-lieu-khach-${params.id.slice(0, 8)}.json"` } : {}) } });
}
