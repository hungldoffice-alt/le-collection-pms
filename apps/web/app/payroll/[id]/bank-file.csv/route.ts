import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** Tải file chuyển khoản lương qua máy chủ web để gắn token đăng nhập. */
export async function GET(_: Request, { params }: { params: { id: string } }) {
  const token = cookies().get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/payroll/${encodeURIComponent(params.id)}/bank-file`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...fwdHeaders() }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'text/csv', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
