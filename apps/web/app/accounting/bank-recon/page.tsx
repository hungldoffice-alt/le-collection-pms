import { fmtDate } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { money } from '@/lib/format';
import { api } from '@/lib/server-api';
import { AutoMatchButton, ImportStatement, ResolveLine } from './recon-client';

type View = {
  bankAccount: string; month: string;
  summary: { lines: number; unmatched: number; matched: number; ignored: number; statementNet: string; bookNet: string; difference: string; bookNotOnStatement: number };
  lines: { id: string; transactionRef: string; valueDate: string; amount: string; description: string; status: 'UNMATCHED' | 'MATCHED' | 'IGNORED'; matchRule: string | null; matchedBy: string | null; ignoreReason: string | null; voucherNo: string | null; bookDate: string | null }[];
  bookOpen: { id: string; postingDate: string; amount: string; voucherNo: string; description: string; propertyId: string | null }[];
};
const RULE: Record<string, string> = { AUTO_REF: 'tự động theo tham chiếu', AUTO_AMOUNT: 'tự động theo số tiền', MANUAL: 'kế toán khớp' };

/** Phase 61: đối soát sao kê ngân hàng với sổ cái tài khoản 112x */
export default async function BankReconPage(props: { searchParams: Promise<{ account?: string; month?: string }> }) {
  const searchParams = await props.searchParams;
  const accounts = await api<{ code: string; name: string }[]>('/bank-recon/accounts');
  if (!accounts.length) return <EmptyState title="Chưa có tài khoản tiền gửi ngân hàng (112x) hạch toán được" />;
  const acc = accounts.find((a) => a.code === searchParams.account)?.code ?? accounts[0].code;
  const month = searchParams.month && /^\d{4}-\d{2}$/.test(searchParams.month) ? searchParams.month : new Date().toISOString().slice(0, 7);
  const v = await api<View>(`/bank-recon?bankAccount=${acc}&month=${month}`);
  const [y, m] = month.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const label = (ym: string) => `${ym.slice(5)}/${ym.slice(0, 4)}`;
  const href = (a: string, mo: string) => `/accounting/bank-recon?account=${a}&month=${mo}`;
  return (
    <div className="space-y-4">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Kế toán</Link>
      <PageHeader title="Đối soát ngân hàng" description="Nhập sao kê, hệ thống tự khớp với chứng từ trên tài khoản ngân hàng (khách chuyển khoản, thu công nợ, trả nhà cung cấp, phí). Dòng không khớp nằm ở mục treo; còn dòng treo trong tháng thì không khoá sổ được." />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {accounts.map((a) => <Link key={a.code} href={href(a.code, month)} className={`rounded-md border px-3 py-1 ${a.code === acc ? 'border-primary font-medium' : 'border-border'}`}>{a.code} {a.name}</Link>)}
        <span className="ml-auto flex items-center gap-2">
          <Link className="rounded-md border border-border px-3 py-1" href={href(acc, prev)}>Tháng {label(prev)}</Link>
          <span className="font-medium">Tháng {label(month)}</span>
          <Link className="rounded-md border border-border px-3 py-1" href={href(acc, next)}>Tháng {label(next)}</Link>
        </span>
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-4">
        <div className="rounded-lg border border-border p-3"><dt className="text-muted-foreground">Dòng sao kê</dt><dd className="text-lg font-semibold tabular-nums">{v.summary.lines}</dd><dd className="text-xs text-muted-foreground">khớp {v.summary.matched}, giải trình {v.summary.ignored}</dd></div>
        <div className={`rounded-lg border p-3 ${v.summary.unmatched ? 'border-destructive/50' : 'border-border'}`}><dt className="text-muted-foreground">Đang treo</dt><dd className="text-lg font-semibold tabular-nums">{v.summary.unmatched}</dd></div>
        <div className="rounded-lg border border-border p-3"><dt className="text-muted-foreground">Phát sinh sao kê / sổ</dt><dd className="tabular-nums">{money(v.summary.statementNet)} / {money(v.summary.bookNet)}</dd><dd className="text-xs text-muted-foreground">chênh {money(v.summary.difference)}</dd></div>
        <div className="rounded-lg border border-border p-3"><dt className="text-muted-foreground">Chứng từ chưa có trên sao kê</dt><dd className="text-lg font-semibold tabular-nums">{v.summary.bookNotOnStatement}</dd></div>
      </dl>
      <div className="flex flex-wrap items-start gap-2"><div className="min-w-0 flex-1"><ImportStatement bankAccount={acc} /></div><AutoMatchButton bankAccount={acc} /></div>
      {v.lines.length === 0 ? <EmptyState title="Chưa có sao kê tháng này" description="Nhập sao kê ở trên." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Ngày</th><th>Tham chiếu</th><th>Nội dung</th><th className="text-right">Số tiền</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {v.lines.map((l) => (
                <tr key={l.id} className={`border-t border-border align-top ${l.status === 'UNMATCHED' ? 'bg-destructive/5' : ''}`}>
                  <td className="py-2 tabular-nums">{fmtDate(l.valueDate)}</td>
                  <td className="font-mono text-xs">{l.transactionRef}</td>
                  <td className="max-w-xs text-xs">{l.description}</td>
                  <td className={`text-right tabular-nums ${l.amount.startsWith('-') ? 'text-destructive' : ''}`}>{money(l.amount)}</td>
                  <td className="text-xs">{l.status === 'MATCHED' ? <>Khớp {l.voucherNo} ({l.bookDate && fmtDate(l.bookDate)})<div className="text-muted-foreground">{RULE[l.matchRule ?? ''] ?? l.matchRule}</div></> : l.status === 'IGNORED' ? <>Giải trình: {l.ignoreReason}<div className="text-muted-foreground">{l.matchedBy}</div></> : 'Treo'}</td>
                  <td className="text-right"><ResolveLine id={l.id} amount={l.amount} status={l.status} book={v.bookOpen} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {v.bookOpen.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">{v.bookOpen.length} chứng từ trên sổ chưa thấy trên sao kê (tiền đang chuyển, ghi sai tài khoản, hoặc chưa nhập sao kê)</summary>
          <ul className="mt-1 space-y-0.5 text-xs">{v.bookOpen.map((b) => <li key={b.id} className="tabular-nums">{fmtDate(b.postingDate)} · {b.voucherNo} · {money(b.amount)} · {b.description}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
