import { fmtDate } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { ExportButtons } from '@/components/pms/export-buttons';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import type { Me, Property } from '@/lib/api';
import { money } from '@/lib/format';
import { hasPermAt } from '@/lib/perm';
import { api, ApiError } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { NoAccess } from '@/components/pms/no-access';

type Buckets = Record<'earned' | 'invoiced' | 'notYetInvoiced' | 'priorYearRevenueInvoiced' | 'nextYearRevenueInvoiced' | 'earnedOnPriorInvoices' | 'invoiceFolioDifference' | 'unlinkedInvoices', string>;
type Pack = {
  year: number; threshold: string;
  value: { buckets: Buckets; unexplained: string }; vat: { buckets: Buckets; unexplained: string };
  notYetInvoiced: { folioId: string; value: string; vat: string }[];
  deposits: { count: number; amount: string; rows: { folioId: string; reservation: string | null; checkIn: string | null; amount: string }[] };
  purchases: { state: string; label: string; count: number; net: string; vat: string; total: string }[];
  cashPaid: { id: string; serial: string; invoiceNo: string; paidAt: string | null; net: string; vat: string; expenseAccount: string; supplier: { name: string } }[];
};

const LINES: [keyof Buckets, string, string][] = [
  ['invoiced', 'Hoá đơn điện tử có mã trong năm', ''],
  ['priorYearRevenueInvoiced', 'Doanh thu năm trước xuất hoá đơn trong năm', '−'],
  ['nextYearRevenueInvoiced', 'Doanh thu sau 31/12 đã nằm trong hoá đơn', '−'],
  ['invoiceFolioDifference', 'Hoá đơn lệch folio, điều chỉnh hoá đơn năm trước', '−'],
  ['unlinkedInvoices', 'Hoá đơn không gắn folio', '−'],
  ['earnedOnPriorInvoices', 'Phát sinh trong năm trên folio đã xuất hoá đơn năm trước', '+'],
  ['notYetInvoiced', 'Doanh thu trong năm chưa xuất hoá đơn đến 31/12', '+'],
];

/** Phase 96: gói đối chiếu thuế năm cho thanh tra, kiểm toán */
export default async function TaxAuditPage(props0: { searchParams: Promise<{ year?: string; property?: string }> }) {
  const searchParams = await props0.searchParams;
  const me = await api<Me>('/auth/me');
  const props = await api<Property[]>('/properties').catch(() => [] as Property[]);
  const global = me.roles.some((r) => r.propertyId === null && ['ADMIN', 'ACCOUNTANT', 'MANAGER'].includes(r.role));
  if (!global && !props.some((p) => hasPermAt(me, 'TAX.AUDIT', p.id))) return <NoAccess what="xem gói đối chiếu thuế năm" who="kế toán và quản lý" code="TAX.AUDIT" />;
  const thisYear = new Date(Date.now() + 7 * 3600_000).getUTCFullYear();
  const year = searchParams.year && /^20\d{2}$/.test(searchParams.year) ? +searchParams.year : thisYear;
  const pid = searchParams.property && props.some((p) => p.id === searchParams.property) ? searchParams.property : global ? '' : props.find((p) => hasPermAt(me, 'TAX.AUDIT', p.id))?.id ?? '';
  const qs = `year=${year}${pid ? `&propertyId=${pid}` : ''}`;
  const p = await api<Pack>(`/accounting/tax-audit-pack?${qs}`).catch((e) => { if (e instanceof ApiError && e.status === 403) return null; throw e; });
  // Máy chủ đòi quyền này cả với kế toán, quản lý cấp chuỗi: thiếu thì báo rõ, không để trang lỗi
  if (!p) return <NoAccess what="xem gói đối chiếu thuế năm" who="kế toán và quản lý" code="TAX.AUDIT" />;
  const ok = p.value.unexplained === '0' && p.vat.unexplained === '0';
  const link = (y: number, prop = pid) => `/accounting/tax-audit?year=${y}${prop ? `&property=${prop}` : ''}`;
  return (
    <div className="space-y-4">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Kế toán</Link>
      <PageHeader
        title="Đối chiếu thuế năm"
        meta={`Năm ${year}`}
        description="Doanh thu PMS đã qua kiểm toán đêm so với hoá đơn điện tử có mã trong năm, giải thích từng khoản chênh lệch thời điểm; tiền khách trả trước chưa phát sinh doanh thu tại 31/12; hoá đơn mua vào từ 5 triệu và các hoá đơn trả tiền mặt bị loại khỏi khấu trừ."
        actions={<ExportButtons href={`/accounting/export/tax-audit?${qs}`} csv />}
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link className="rounded-md border border-border px-3 py-1" href={link(year - 1)}>Năm {year - 1}</Link>
        <span className="font-medium">Năm {year}</span>
        {year < thisYear && <Link className="rounded-md border border-border px-3 py-1" href={link(year + 1)}>Năm {year + 1}</Link>}
        {global && (
          <span className="ml-2 flex flex-wrap gap-1">
            <Link className={cn('rounded-full border px-3 py-1', !pid && 'border-brand bg-brand text-brand-fg')} href={link(year, '')}>Toàn chuỗi</Link>
            {props.map((x) => <Link key={x.id} className={cn('rounded-full border px-3 py-1', pid === x.id && 'border-brand bg-brand text-brand-fg')} href={link(year, x.id)}>{x.name}</Link>)}
          </span>
        )}
      </div>
      <p className={cn('rounded-lg border px-3 py-2 text-sm', ok ? 'border-success/50 bg-success/10' : 'border-destructive/50 bg-destructive/10')}>
        {ok ? 'Không còn chênh lệch không giải thích được giữa doanh thu PMS và hoá đơn điện tử.' : `Còn chênh lệch không giải thích được: ${money(p.value.unexplained)} chưa thuế, ${money(p.vat.unexplained)} thuế. Báo bộ phận kỹ thuật kiểm tra.`}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="py-1">Khoản mục</th><th className="w-8"><span className="sr-only">Thao tác</span></th><th className="text-right">Chưa thuế</th><th className="text-right">Thuế GTGT</th></tr></thead>
          <tbody className="tabular-nums">
            {LINES.map(([k, label, sign]) => (
              <tr key={k} className="border-t border-border"><td className="py-1.5">{label}</td><td className="text-center">{sign}</td><td className="text-right">{money(p.value.buckets[k])}</td><td className="text-right">{money(p.vat.buckets[k])}</td></tr>
            ))}
            <tr className="border-t-2 border-border font-semibold"><td className="py-1.5">Doanh thu PMS ghi nhận trong năm</td><td /><td className="text-right">{money(p.value.buckets.earned)}</td><td className="text-right">{money(p.vat.buckets.earned)}</td></tr>
          </tbody>
        </table>
      </div>
      <section className="space-y-1 text-sm">
        <h2 className="font-medium">Tiền khách trả trước chưa phát sinh doanh thu tại 31/12/{year}: {money(p.deposits.amount)} ({p.deposits.count} folio)</h2>
        {p.deposits.rows.length > 0 && (
          <ul className="grid gap-x-4 text-xs text-muted-foreground sm:grid-cols-3">
            {p.deposits.rows.slice(0, 30).map((d) => <li key={d.folioId}>{d.reservation ?? 'Folio vãng lai'}{d.checkIn ? `, đến ${fmtDate(d.checkIn)}` : ''}: {money(d.amount)}</li>)}
          </ul>
        )}
      </section>
      <section className="space-y-1 text-sm">
        <h2 className="font-medium">Hoá đơn mua vào từ {money(p.threshold)} (gồm thuế)</h2>
        {p.purchases.length === 0 ? <p className={ui.empty}>Không có hoá đơn từ ngưỡng trong năm.</p> : (
          <ul className="text-xs">{p.purchases.map((x) => <li key={x.state}>{x.label}: {x.count} hoá đơn, tiền hàng {money(x.net)}, thuế {money(x.vat)}</li>)}</ul>
        )}
        {p.cashPaid.length > 0 && (
          <>
            <h3 className="pt-2 font-medium text-destructive">Trả tiền mặt: thuế không khấu trừ, chi phí không được trừ khi quyết toán TNDN</h3>
            <ul className="text-xs">{p.cashPaid.map((c) => <li key={c.id}>{c.supplier.name} {c.serial}/{c.invoiceNo}, trả {c.paidAt ? fmtDate(c.paidAt) : ''}, TK {c.expenseAccount}: tiền hàng {money(c.net)}, thuế {money(c.vat)}</li>)}</ul>
          </>
        )}
      </section>
    </div>
  );
}
