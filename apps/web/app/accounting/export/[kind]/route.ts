import { cookies } from 'next/headers';
import { API_URL } from '@/lib/api';
import { fwdHeaders, TOKEN_COOKIE } from '@/lib/server-api';

const KINDS: Record<string, string> = { journal: 'journal.csv', 'trial-balance': 'trial-balance.csv', ledger: 'ledger.csv', partners: 'partners.csv', 'partner-ledger': 'partner-ledger.csv', 'purchase-invoices': 'purchase-invoices.csv', b01: 'statements/b01.csv', b02: 'statements/b02.csv', vouchers: 'journal-vouchers', 'tax-audit': 'tax-audit-pack' };

/** Tải sổ sách dạng CSV qua máy chủ web để gắn token đăng nhập. */
export async function GET(req: Request, props: { params: Promise<{ kind: string }> }) {
  const params = await props.params;
  const sp = new URL(req.url).searchParams;
  const period = sp.get('period') ?? '';
  const file = params.kind === 'vat' && /^\d{4}-((0[1-9]|1[0-2])|Q[1-4])$/.test(period) ? `vat-returns/${period}/csv` : KINDS[params.kind];
  if (!file) return new Response('Không có', { status: 404 });
  if (params.kind === 'vat') sp.delete('period');
  const qs = sp.toString();
  const token = (await cookies()).get(TOKEN_COOKIE)?.value;
  const r = await fetch(`${API_URL}/accounting/${file}?${qs}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await fwdHeaders()) }, cache: 'no-store' });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('content-type') ?? 'text/csv', 'Content-Disposition': r.headers.get('content-disposition') ?? 'attachment' } });
}
