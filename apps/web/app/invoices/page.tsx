import { FilterForm } from '@/components/pms/filter-form';
import { fmtDateTime } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import Link from 'next/link';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Button } from '@/components/ui/button';
import { LinkTabs } from '@/components/ui/link-tabs';
import { cn } from '@/lib/utils';
import { CompanyForm, InvoiceRowView, PendingList, RunNowButton, SeriesForm } from './invoices-client';
import { STATUS_LABEL, type Company, type InvStatus, type InvoiceList, type LateInvoice, type PendingFolio, type Series } from './types';
import { ExportButtons } from '@/components/pms/export-buttons';
import { PageNav, pageOf } from '@/components/pms/page-nav';
import { foldText } from '@/lib/front-desk';

const PAGE = 25;

const CASHIER = ['FRONT_OFFICE', 'ACCOUNTANT', 'MANAGER', 'SPA', 'FNB', 'VIEWER'];
const STATUSES: InvStatus[] = ['ISSUED', 'PENDING', 'FAILED', 'REPLACED'];
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const vnTime = (iso: string) => fmtDateTime(iso);

/** Hoá đơn điện tử khởi tạo từ máy tính tiền: xuất khi khách thanh toán, tự xuất cho người tiêu dùng nếu khách không lấy. */
export default async function InvoicesPage(
  props: { searchParams: Promise<{ property?: string; tab?: string; status?: string; from?: string; to?: string; q?: string; page?: string }> }
) {
  const searchParams = await props.searchParams;
  const [me, all] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const roleAt = (pid: string | null, roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (pid === null || r.propertyId === null || r.propertyId === pid)));
  const allowed = all.filter((p) => roleAt(p.id, CASHIER));
  const pid = searchParams.property && allowed.some((p) => p.id === searchParams.property) ? searchParams.property : allowed[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const canAct = roleAt(pid, ['FRONT_OFFICE', 'ACCOUNTANT', 'MANAGER', 'SPA', 'FNB']);
  const isFinance = roleAt(pid, ['ACCOUNTANT', 'MANAGER']);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const tab = searchParams.tab === 'issued' ? 'issued' : searchParams.tab === 'settings' && isFinance ? 'settings' : 'pending';
  const today = vnToday();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.from ?? '') ? searchParams.from! : new Date(Date.parse(today) - 6 * 86_400_000).toISOString().slice(0, 10);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.to ?? '') ? searchParams.to! : today;
  const status = STATUSES.includes(searchParams.status as InvStatus) ? (searchParams.status as InvStatus) : undefined;
  const href = (o: Record<string, string>) => '/invoices?' + new URLSearchParams({ property: pid, ...o }).toString();

  const [pending, list, company, series, late] = await Promise.all([
    api<PendingFolio[]>(`/properties/${pid}/einvoices/pending`),
    api<InvoiceList>(`/properties/${pid}/einvoices?from=${from}&to=${to}${status ? `&status=${status}` : ''}`),
    api<Company | null>('/company'),
    isFinance ? api<Series[]>('/einvoice-series') : Promise.resolve([] as Series[]),
    api<LateInvoice[]>(`/properties/${pid}/einvoices/late`).catch(() => [] as LateInvoice[]),
  ]);
  const s = list.summary;
  // Rà giao diện 26/12: tìm theo người mua, mã số thuế, số hoặc ký hiệu hoá đơn; mỗi trang 25 hoá đơn.
  const find = (searchParams.q ?? '').trim();
  const key = foldText(find);
  const found = key ? list.items.filter((r) => foldText(`${r.buyer} ${r.buyerTaxCode ?? ''} ${r.number ?? ''} ${r.template}${r.symbol} ${r.taxAuthorityCode ?? ''}`).includes(key)) : list.items;
  const page = pageOf(searchParams.page, found.length, PAGE);
  const rows = found.slice((page - 1) * PAGE, page * PAGE);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader
        title="Hoá đơn điện tử"
        description="Hoá đơn khởi tạo từ máy tính tiền, lập cho từng lần khách thanh toán. Khách không lấy thông tin thì sau 30 phút hệ thống tự xuất cho người tiêu dùng."
        actions={isFinance ? <RunNowButton propertyId={pid} /> : undefined}
      />
      {allowed.length > 1 && <PropertyChips items={allowed} active={pid} href={(id) => href({ property: id, tab })} />}
      {!company && (
        <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
          Chưa nhập thông tin người bán (tên công ty, mã số thuế, địa chỉ) nên chưa xuất được hoá đơn. {isAdmin ? 'Nhập ở tab Cài đặt.' : 'Nhờ quản trị hệ thống nhập ở tab Cài đặt.'}
        </p>
      )}
      {late.length > 0 && (
        <div role="alert" className="space-y-1 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm">
          <p className="font-medium">{late.length} hoá đơn chưa có mã của cơ quan thuế quá hạn: hoá đơn máy tính tiền phải gửi trong ngày lập.</p>
          <ul className="text-xs">
            {late.slice(0, 5).map((x) => (
              <li key={x.id}>
                {x.symbol} lập {fmtDateTime(x.createdAt)}: {x.sla === 'MISSED_DAY' ? 'đã sang ngày, chưa có mã' : x.sla === 'FAILED' ? `gửi lỗi${x.error ? ` (${x.error})` : ''}, bấm Gửi lại ở tab Đã xuất` : `chưa có mã sau ${x.attempts} lần gửi`}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Chờ xuất" value={pending.length} sub="folio đã thanh toán" tone={pending.some((p) => p.problem) ? 'down' : undefined} />
        <Stat label="Đã cấp mã" value={s.ISSUED} sub={`${from.split('-').reverse().slice(0, 2).join('/')}–${to.split('-').reverse().slice(0, 2).join('/')}`} />
        <Stat label="Doanh thu trên hoá đơn" value={<Money value={s.total} />} sub={<>thuế <Money value={s.vat} /></>} />
        <Stat label="Lỗi" value={s.FAILED} tone={s.FAILED ? 'down' : undefined} sub={s.FAILED ? 'cần gửi lại' : 'không có'} />
      </div>
      <LinkTabs
        active={tab}
        items={[
          { key: 'pending', label: 'Chờ xuất', href: href({}), count: pending.length },
          { key: 'issued', label: 'Đã xuất', href: href({ tab: 'issued' }) },
          ...(isFinance ? [{ key: 'settings', label: 'Cài đặt', href: href({ tab: 'settings' }) }] : []),
        ]}
      />

      {tab === 'pending' &&
        (pending.length === 0 ? (
          <EmptyState title="Không còn folio chờ xuất hoá đơn" description="Khi trả phòng hoặc thanh toán spa, nhà hàng, folio hiện ở đây để nhập thông tin công ty nếu khách cần." />
        ) : (
          <PendingList items={pending} canIssue={canAct && !!company} now={Date.now()} />
        ))}

      {tab === 'issued' && (
        <>
          <FilterForm className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="property" value={pid} />
            <input type="hidden" name="tab" value="issued" />
            <label className="grid gap-1 text-sm">Từ ngày<DateInput name="from" defaultValue={from} className="h-11 rounded-md border border-input bg-card px-2" /></label>
            <label className="grid gap-1 text-sm">Đến ngày<DateInput name="to" defaultValue={to} className="h-11 rounded-md border border-input bg-card px-2" /></label>
            <label className="grid gap-1 text-sm">Tìm hoá đơn<input type="search" name="q" defaultValue={find} placeholder="Người mua, mã số thuế, số hoá đơn" className="h-11 w-64 rounded-md border border-input bg-card px-3" /></label>
            {status && <input type="hidden" name="status" value={status} />}
            {isFinance && (
              <ExportButtons href={`/invoices/export.csv?property=${pid}&from=${from}&to=${to}`} csv />
            )}
          </FilterForm>
          <div className="flex flex-wrap gap-2">
            {[undefined, ...STATUSES].map((st) => (
              <Link
                key={st ?? 'all'}
                href={href({ tab: 'issued', from, to, ...(find ? { q: find } : {}), ...(st ? { status: st } : {}) })}
                aria-current={status === st ? 'true' : undefined}
                className={cn('inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm', status === st ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}
              >
                {st ? STATUS_LABEL[st] : 'Tất cả'} {st && <span className="tabular-nums opacity-80">{s[st]}</span>}
              </Link>
            ))}
          </div>
          {list.items.length === 0 ? (
            <EmptyState title="Chưa có hoá đơn trong khoảng ngày này" />
          ) : found.length === 0 ? (
            <EmptyState title={`Không có hoá đơn nào khớp "${find}"`} description="Thử tên người mua, mã số thuế hoặc số hoá đơn khác, hoặc nới khoảng ngày." />
          ) : (
            <>
              {key && <p className="text-sm text-muted-foreground">{found.length} trên {list.items.length} hoá đơn khớp "{find}"</p>}
              <ul className="divide-y rounded-xl border bg-card">
                {rows.map((r) => <InvoiceRowView key={r.id} r={r} canAct={canAct} isFinance={isFinance} />)}
              </ul>
              <PageNav total={found.length} page={page} size={PAGE} href={(n) => href({ tab: 'issued', from, to, ...(find ? { q: find } : {}), ...(status ? { status } : {}), page: String(n) })} unit="hoá đơn" />
            </>
          )}
        </>
      )}

      {tab === 'settings' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <CompanyForm company={company} editable={isAdmin} />
          <SeriesForm series={series.filter((x) => allowed.some((p) => p.id === x.propertyId))} names={Object.fromEntries(all.map((p) => [p.id, p.name]))} />
        </div>
      )}
    </div>
  );
}
