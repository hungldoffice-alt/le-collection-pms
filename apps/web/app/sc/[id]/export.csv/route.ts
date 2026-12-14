import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Tải file chia SC qua máy chủ web để gắn token đăng nhập. */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/sc-periods/${encodeURIComponent(params.id)}/export.csv${new URL(req.url).searchParams.get('format') === 'xlsx' ? '?format=xlsx' : ''}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'text/csv', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
