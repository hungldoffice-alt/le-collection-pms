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
import { CompanyForm, InvoiceRowView, IssueButton, RunNowButton, SeriesForm } from './invoices-client';
import { STATUS_LABEL, type Company, type InvStatus, type InvoiceList, type LateInvoice, type PendingFolio, type Series } from './types';
import { ExportButtons } from '@/components/pms/export-buttons';

const CASHIER = ['FRONT_OFFICE', 'ACCOUNTANT', 'MANAGER', 'SPA', 'FNB', 'VIEWER'];
const STATUSES: InvStatus[] = ['ISSUED', 'PENDING', 'FAILED', 'REPLACED'];
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const vnTime = (iso: string) => fmtDateTime(iso);

/** Hoá đơn điện tử khởi tạo từ máy tính tiền: xuất khi khách thanh toán, tự xuất cho người tiêu dùng nếu khách không lấy. */
export default async function InvoicesPage(
  props: { searchParams: Promise<{ property?: string; tab?: string; status?: string; from?: string; to?: string }> }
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
          <ul className="divide-y rounded-xl border bg-card">
            {pending.map((p) => (
              <li key={p.folioId} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {p.guest ?? p.label} {p.reservationCode && <span className="font-normal text-muted-foreground">· {p.reservationCode}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Thanh toán {vnTime(p.closedAt)} · {p.problem ? <span className="text-destructive">{p.problem}</span> : `tự xuất cho người tiêu dùng lúc ${vnTime(p.autoAt)}`}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3">
                  {Number(p.total) > 0 && <Money value={p.total} className="font-medium" />}
                  {canAct && !p.problem && company && <IssueButton folioId={p.folioId} title={p.guest ?? p.label} />}
                </div>
              </li>
            ))}
          </ul>
        ))}

      {tab === 'issued' && (
        <>
          <form className="flex flex-wrap items-end gap-2" action="/invoices">
            <input type="hidden" name="property" value={pid} />
            <input type="hidden" name="tab" value="issued" />
            <label className="grid gap-1 text-sm">Từ ngày<DateInput name="from" defaultValue={from} className="h-11 rounded-md border border-input bg-card px-2" /></label>
            <label className="grid gap-1 text-sm">Đến ngày<DateInput name="to" defaultValue={to} className="h-11 rounded-md border border-input bg-card px-2" /></label>
            <Button variant="outline" className="h-10">Xem</Button>
            {isFinance && (
              <ExportButtons href={`/invoices/export.csv?property=${pid}&from=${from}&to=${to}`} csv />
            )}
          </form>
          <div className="flex flex-wrap gap-2">
            {[undefined, ...STATUSES].map((st) => (
              <Link
                key={st ?? 'all'}
                href={href({ tab: 'issued', from, to, ...(st ? { status: st } : {}) })}
                aria-current={status === st ? 'true' : undefined}
                className={cn('inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm', status === st ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}
              >
                {st ? STATUS_LABEL[st] : 'Tất cả'} {st && <span className="tabular-nums opacity-80">{s[st]}</span>}
              </Link>
            ))}
          </div>
          {list.items.length === 0 ? (
            <EmptyState title="Chưa có hoá đơn trong khoảng ngày này" />
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {list.items.map((r) => <InvoiceRowView key={r.id} r={r} canAct={canAct} isFinance={isFinance} />)}
            </ul>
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
