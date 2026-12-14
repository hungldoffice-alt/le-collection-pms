import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

/** 15/12: nhập bảng lương từ file Excel (multipart: file, month, dryRun, insureAllOfficial); không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) };
  const r = await fetch(`${API_URL}/payroll/import`, { method: 'POST', body: await req.formData(), headers, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'private, no-store' } });
}
