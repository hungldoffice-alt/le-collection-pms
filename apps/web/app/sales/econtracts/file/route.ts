import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const ID = /^[0-9a-f-]{36}$/i;
const STEPS = ['draft', 'counterparty', 'internal'];
const auth = async () => {
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) };
};

/** Phase 155: tải tệp PDF hợp đồng điện tử theo bước (tệp niêm phong, máy chủ ghi nhật ký mỗi lần tải và kiểm SHA-256) */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get('id') ?? '';
  const step = q.get('step') ?? '';
  if (!ID.test(id) || !STEPS.includes(step)) return Response.json({ message: 'Thiếu hợp đồng hoặc bước' }, { status: 400 });
  const r = await fetch(`${API_URL}/econtracts/${id}/files/${step}`, { headers: await auth(), cache: 'no-store' });
  return new Response(r.body, {
    status: r.status,
    headers: {
      'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** Tải tệp PDF (multipart) lên theo bước: bản nháp, bản đối tác đã ký, bản công ty ký số; không qua server action (giới hạn 1 MB) */
export async function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get('id') ?? '';
  const step = q.get('step') ?? '';
  if (!ID.test(id) || !STEPS.includes(step)) return Response.json({ message: 'Thiếu hợp đồng hoặc bước' }, { status: 400 });
  const path = step === 'draft' ? 'draft' : step === 'counterparty' ? 'counterparty-signed' : 'internal-signed';
  const r = await fetch(`${API_URL}/econtracts/${id}/${path}`, { method: 'POST', body: await req.formData(), headers: await auth(), cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'application/json' } });
}
