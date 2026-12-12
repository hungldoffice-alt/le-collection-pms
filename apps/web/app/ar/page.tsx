import { DateInput } from '@/components/pms/date-input';
import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { FileSpreadsheet } from 'lucide-react';
import type { ArAccount, ArInvoiceRow, ArReceiptRow, ArStatement, CityLedgerQueue, Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { StatusBadge } from '@/components/pms/status';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { LinkTabs } from '@/components/ui/link-tabs';
import { dmy, vndShort } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { PrintButton } from '@/components/pms/print-button';
import { loadPrintHeader, PrintLetterhead, SignatureBlock } from '@/components/pms/print-document';
import { AccountEdit, ApplyForm, CompanyForm, ReceiptForm, TransferTable, UnapplyButton } from './ar-client';

type SP = { tab?: string; agentId?: string; status?: string; property?: string; from?: string; to?: string; all?: string };
const KIND: Record<string, string> = { TA: 'Đại lý', TO: 'Lữ hành', OTA: 'OTA', CORPORATE: 'Công ty' };
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/** Công nợ phải thu theo hoá đơn: đối tác và hạn mức, hoá đơn, phiếu thu và cấn trừ, chuyển công nợ, sao kê. */
export default async function ArPage({ searchParams: sp }: { searchParams: SP }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const has = (...roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || roles.includes(r.role));
  const books = has('ACCOUNTANT', 'MANAGER');
  const sales = has('SALES');
  const front = has('FRONT_OFFICE');
  const tabs = [
    ...(books || sales ? [['accounts', 'Đối tác, công ty'], ['invoices', 'Hoá đơn công nợ']] : []),
    ...(books ? [['receipts', 'Thu tiền, cấn trừ']] : []),
    ...(books || front ? [['transfer', 'Chuyển công nợ']] : []),
    ...(books || sales ? [['statement', 'Sao kê']] : []),
  ] as [string, string][];
  if (!tabs.length) return <EmptyState title="Phần công nợ dành cho kế toán, kinh doanh, lễ tân và quản lý" />;
  const tab = tabs.some(([k]) => k === sp.tab) ? sp.tab! : tabs[0][0];
  const href = (t: string) => `/ar?tab=${t}`;
  const accounts = books || sales ? await api<ArAccount[]>('/ar/accounts') : [];

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <PageHeader title="Công nợ phải thu" description="Mỗi lần chuyển công nợ từ folio sang đối tác tạo một hoá đơn công nợ. Phiếu thu cấn trừ vào từng hoá đơn, toàn phần hoặc một phần." />
        {(books || sales) && <Link href="/ar/dunning" className="text-sm text-primary underline underline-offset-4">Tuổi nợ theo pháp nhân, nhắc nợ, khoá tín dụng</Link>}
      </div>
      <div className="print:hidden"><LinkTabs items={tabs.map(([k, label]) => ({ key: k, label, href: href(k) }))} active={tab} /></div>
      {tab === 'accounts' && <Accounts accounts={accounts} canEdit={books} canCreate={books || sales} />}
      {tab === 'invoices' && <Invoices accounts={accounts} sp={sp} />}
      {tab === 'receipts' && <Receipts accounts={accounts} sp={sp} props={props.filter((p) => hasRooms(p.kind))} />}
      {tab === 'transfer' && <Transfer props={props.filter((p) => hasRooms(p.kind) && (me.roles.some((r) => r.propertyId === null) || me.roles.some((r) => r.propertyId === p.id)))} sp={sp} canAddPartner={books || sales} />}
      {tab === 'statement' && <Statement accounts={accounts} sp={sp} />}
    </div>
  );
}

function Accounts({ accounts, canEdit, canCreate }: { accounts: ArAccount[]; canEdit: boolean; canCreate: boolean }) {
  const sum = (k: 'outstanding' | 'overdue' | 'unapplied') => accounts.reduce((a, x) => a + BigInt(x[k]), 0n).toString();
  const rows = accounts.filter((a) => a.isActive || a.outstanding !== '0');
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Tổng còn phải thu" value={<Money value={sum('outstanding')} />} />
        <Stat label="Đã quá hạn" value={<Money value={sum('overdue')} />} />
        <Stat label="Tiền thu chưa cấn trừ" value={<Money value={sum('unapplied')} />} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <section className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground">
              <tr><th className="px-3 py-2 font-medium">Đối tác</th><th className="px-3 py-2 font-medium">Loại</th><th className="px-3 py-2 text-right font-medium">Còn nợ</th><th className="px-3 py-2 text-right font-medium">Quá hạn</th><th className="px-3 py-2 text-right font-medium">Hạn mức</th><th className="px-3 py-2 font-medium">Hạn trả</th>{canEdit && <th />}</tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-t align-top">
                  <td className="px-3 py-2"><Link className="font-medium underline-offset-2 hover:underline" href={`/ar?tab=statement&agentId=${a.id}`}>{a.name}</Link><div className="text-xs text-muted-foreground">{a.code}{a.taxCode && ` · MST ${a.taxCode}`}</div></td>
                  <td className="px-3 py-2">{KIND[a.kind] ?? a.kind}</td>
                  <td className="px-3 py-2 text-right"><Money value={a.outstanding} />{a.openInvoices > 0 && <div className="text-xs text-muted-foreground">{a.openInvoices} hoá đơn</div>}</td>
                  <td className={cn('px-3 py-2 text-right', a.overdue !== '0' && 'text-destructive')}><Money value={a.overdue} /></td>
                  <td className="px-3 py-2 text-right">{a.creditLimit === null ? <span className="text-muted-foreground">Không giới hạn</span> : <><Money value={a.creditLimit} /><div className={cn('text-xs', a.available?.startsWith('-') ? 'text-destructive' : 'text-muted-foreground')}>còn <Money value={a.available ?? '0'} /></div></>}</td>
                  <td className="px-3 py-2">{a.paymentTermDays} ngày</td>
                  {canEdit && <td className="px-3 py-2"><AccountEdit id={a.id} creditLimit={a.creditLimit} paymentTermDays={a.paymentTermDays} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {canCreate && <CompanyForm />}
      </div>
    </div>
  );
}

async function Invoices({ accounts, sp }: { accounts: ArAccount[]; sp: SP }) {
  const st = sp.status && ['OPEN', 'PAID', 'VOID'].includes(sp.status) ? sp.status : 'OPEN';
  const q = new URLSearchParams({ status: st, ...(sp.agentId ? { agentId: sp.agentId } : {}) });
  const rows = await api<ArInvoiceRow[]>(`/ar/invoices?${q}`);
  const today_ = today();
  return (
    <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-3" action="/ar">
        <input type="hidden" name="tab" value="invoices" />
        <label className="text-xs text-muted-foreground">Đối tác
          <select name="agentId" defaultValue={sp.agentId ?? ''} className={cn(ui.input, 'w-64')}>
            <option value="">Tất cả</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Trạng thái
          <select name="status" defaultValue={st} className={cn(ui.input, 'w-40')}><option value="OPEN">Còn nợ</option><option value="PAID">Đã thu đủ</option><option value="VOID">Đã huỷ</option></select>
        </label>
        <button className={ui.ghost}>Lọc</button>
      </form>
      {rows.length === 0 ? <EmptyState title="Không có hoá đơn công nợ nào" /> : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Số</th><th className="px-3 py-2 font-medium">Ngày</th><th className="px-3 py-2 font-medium">Hạn</th><th className="px-3 py-2 font-medium">Đối tác</th><th className="px-3 py-2 font-medium">Khách</th><th className="px-3 py-2 text-right font-medium">Số tiền</th><th className="px-3 py-2 text-right font-medium">Còn lại</th><th className="px-3 py-2 font-medium">Trạng thái</th></tr></thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id} className="border-t">
                  <td className="px-3 py-2 tabular-nums">{i.invoiceNo}</td>
                  <td className="px-3 py-2 tabular-nums">{dmy(i.issueDate)}</td>
                  <td className={cn('px-3 py-2 tabular-nums', i.status === 'OPEN' && i.dueDate.slice(0, 10) < today_ && 'text-destructive')}>{dmy(i.dueDate)}</td>
                  <td className="px-3 py-2">{i.agent.name}</td>
                  <td className="px-3 py-2">{i.reservationId ? <Link className="underline" href={`/reservations/${i.reservationId}`}>{i.guestName}</Link> : i.guestName}<div className="text-xs text-muted-foreground">{i.propertyId}</div></td>
                  <td className="px-3 py-2 text-right"><Money value={i.amount} /></td>
                  <td className="px-3 py-2 text-right"><Money value={i.open} />{i.allocations.length > 0 && <div className="text-xs text-muted-foreground">{i.allocations.map((a) => a.receipt.receiptNo).join(', ')}</div>}</td>
                  <td className="px-3 py-2"><StatusBadge status={i.status === 'OPEN' ? 'UNPAID' : i.status === 'VOID' ? 'CANCELLED' : 'PAID'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

async function Receipts({ accounts, sp, props }: { accounts: ArAccount[]; sp: SP; props: Property[] }) {
  const agentId = sp.agentId && accounts.some((a) => a.id === sp.agentId) ? sp.agentId : undefined;
  const [receipts, open] = await Promise.all([
    api<ArReceiptRow[]>(`/ar/receipts${agentId ? `?agentId=${agentId}` : ''}`),
    agentId ? api<ArInvoiceRow[]>(`/ar/invoices?agentId=${agentId}&status=OPEN`) : Promise.resolve([] as ArInvoiceRow[]),
  ]);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-3">
        <form className="flex flex-wrap items-end gap-3" action="/ar">
          <input type="hidden" name="tab" value="receipts" />
          <label className="text-xs text-muted-foreground">Đối tác
            <select name="agentId" defaultValue={agentId ?? ''} className={cn(ui.input, 'w-64')}>
              <option value="">Tất cả</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.outstanding !== '0' ? ` · nợ ${Number(a.outstanding).toLocaleString('vi-VN')}` : ''}</option>)}
            </select>
          </label>
          <button className={ui.ghost}>Xem</button>
        </form>
        {!agentId && <p className="text-sm text-muted-foreground">Chọn một đối tác để cấn trừ phiếu thu vào hoá đơn còn nợ.</p>}
        {receipts.length === 0 ? <EmptyState title="Chưa có phiếu thu công nợ" /> : (
          <ul className="space-y-3">
            {receipts.map((r) => (
              <li key={r.id} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium"><span className="tabular-nums">{r.receiptNo}</span> · {r.agent.name}</span>
                  <span className="tabular-nums">{dmy(r.date)} · {r.method === 'CASH' ? 'Tiền mặt' : 'Ngân hàng'} · <Money value={r.amount} /></span>
                </div>
                {r.description && <p className="text-muted-foreground">{r.description}</p>}
                {r.allocations.length > 0 && (
                  <ul className="divide-y rounded-md border">
                    {r.allocations.map((a) => (
                      <li key={a.id} className={cn('flex items-center justify-between gap-2 px-3 py-1.5', a.unappliedAt && 'text-muted-foreground line-through')}>
                        <span>Cấn trừ {a.invoice.invoiceNo}</span>
                        <span className="flex items-center gap-3"><Money value={a.amount} />{!a.unappliedAt && <UnapplyButton id={a.id} />}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex justify-between text-xs text-muted-foreground"><span>Đã cấn trừ <Money value={r.applied} /></span><span>Chưa cấn trừ <Money value={r.unapplied} /></span></div>
                {agentId && r.unapplied !== '0' && open.length > 0 && <ApplyForm receiptId={r.id} free={r.unapplied} invoices={open.map((i) => ({ id: i.id, label: `${i.invoiceNo} · ${i.guestName ?? ''} · còn ${Number(i.open).toLocaleString('vi-VN')}`, open: i.open }))} />}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ReceiptForm agents={accounts.map((a) => ({ id: a.id, name: a.name, outstanding: a.outstanding }))} agentId={agentId} props={props.map((p) => ({ id: p.id, name: p.name }))} today={today()} />
    </div>
  );
}

async function Transfer({ props, sp, canAddPartner }: { props: Property[]; sp: SP; canAddPartner: boolean }) {
  const prop = props.find((p) => p.id === sp.property) ?? props[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  const all = sp.all === '1';
  const q = await api<CityLedgerQueue>(`/properties/${prop.id}/city-ledger-queue${all ? '?all=1' : ''}`);
  return (
    <div className="space-y-3">
      <PropertyChips items={props} active={prop.id} href={(id) => `/ar?tab=transfer&property=${id}${all ? '&all=1' : ''}`} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground">Folio còn nợ của khách {all ? 'đang ở' : `đến hạn trả phòng (ngày ${dmy(q.businessDate)})`}. Chọn đối tác nhận nợ rồi chuyển một lần nhiều folio; folio nào lỗi (vượt hạn mức…) sẽ báo riêng.</p>
        <Link className="underline" href={`/ar?tab=transfer&property=${prop.id}${all ? '' : '&all=1'}`}>{all ? 'Chỉ khách đến hạn trả phòng' : 'Xem tất cả khách đang ở'}</Link>
      </div>
      {q.agents.length === 0 && (
        <Alert title="Chưa có đối tác công nợ nào">
          {canAddPartner ? (
            <>Thêm công ty, đại lý ở tab <Link className="underline" href="/ar?tab=accounts">Đối tác, công ty</Link> trước, rồi quay lại chuyển công nợ.</>
          ) : (
            'Nhờ kế toán hoặc kinh doanh thêm công ty, đại lý nhận nợ, rồi quay lại chuyển công nợ.'
          )}
        </Alert>
      )}
      {q.items.length === 0 ? <EmptyState title="Không có folio nào còn nợ" /> : <TransferTable propertyId={prop.id} items={q.items} agents={q.agents.map((a) => ({ id: a.id, name: a.available === null ? a.name : `${a.name} (còn hạn mức ${vndShort(BigInt(a.available))})` }))} />}
    </div>
  );
}

async function Statement({ accounts, sp }: { accounts: ArAccount[]; sp: SP }) {
  const t = today();
  const from = sp.from ?? t.slice(0, 8) + '01';
  const to = sp.to ?? t;
  const agentId = sp.agentId && accounts.some((a) => a.id === sp.agentId) ? sp.agentId : undefined;
  let s: ArStatement | null = null;
  let err = '';
  if (agentId) {
    try {
      s = await api<ArStatement>(`/ar/statement?agentId=${agentId}&from=${from}&to=${to}`);
    } catch (e) {
      err = e instanceof ApiError ? String(e.message) : 'Không tải được sao kê';
    }
  }
  return (
    <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-3 print:hidden" action="/ar">
        <input type="hidden" name="tab" value="statement" />
        <label className="text-xs text-muted-foreground">Đối tác
          <select name="agentId" defaultValue={agentId ?? ''} className={cn(ui.input, 'w-64')}>
            <option value="" disabled>Chọn đối tác</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Từ ngày<DateInput name="from" defaultValue={from} className={ui.input} /></label>
        <label className="text-xs text-muted-foreground">Đến ngày<DateInput name="to" defaultValue={to} className={ui.input} /></label>
        <button className={ui.primary}>Xem sao kê</button>
        {s && (
          <span className="ml-auto flex gap-2">
            <PrintButton />
            <a className={buttonVariants({ variant: 'outline' })} href={`/ar/statement.xlsx?agentId=${agentId}&from=${from}&to=${to}`}><FileSpreadsheet /> Tải Excel</a>
          </span>
        )}
      </form>
      {err && <Alert variant="destructive">{err}</Alert>}
      {!agentId && <EmptyState title="Chọn đối tác để xem sao kê" />}
      {s && (
        <article className="space-y-3 rounded-xl border bg-card p-4 print:border-0 print:p-0">
          <div className="hidden print:block"><PrintLetterhead data={await loadPrintHeader()} /></div>
          <header>
            <h1 className="font-display text-xl font-semibold print:font-sans print:text-lg print:font-bold print:uppercase">Sao kê công nợ</h1>
            <p className="text-sm">{s.agent.name}{s.agent.taxCode && ` · MST ${s.agent.taxCode}`}</p>
            {s.agent.address && <p className="text-sm text-muted-foreground">{s.agent.address}</p>}
            <p className="text-sm text-muted-foreground">Từ {dmy(s.from)} đến {dmy(s.to)}</p>
          </header>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5 font-medium">Ngày</th><th className="py-1.5 font-medium">Số</th><th className="py-1.5 font-medium">Diễn giải</th><th className="py-1.5 font-medium">Hạn</th><th className="py-1.5 text-right font-medium">Phát sinh</th><th className="py-1.5 text-right font-medium">Đã thu</th><th className="py-1.5 text-right font-medium">Số dư</th></tr></thead>
            <tbody>
              <tr className="border-t"><td colSpan={6} className="py-1.5 text-muted-foreground">Số dư đầu kỳ</td><td className="py-1.5 text-right"><Money value={s.opening} /></td></tr>
              {s.lines.map((l, i) => (
                <tr key={i} className="border-t">
                  <td className="py-1.5 tabular-nums">{dmy(l.date)}</td><td className="py-1.5 tabular-nums">{l.no}</td><td className="py-1.5">{l.description}</td><td className="py-1.5 tabular-nums">{l.dueDate ? dmy(l.dueDate) : ''}</td>
                  <td className="py-1.5 text-right">{l.debit !== '0' && <Money value={l.debit} />}</td><td className="py-1.5 text-right">{l.credit !== '0' && <Money value={l.credit} />}</td><td className="py-1.5 text-right"><Money value={l.balance} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 font-medium"><tr><td colSpan={4} className="py-2">Cộng phát sinh, số dư cuối kỳ</td><td className="py-2 text-right"><Money value={s.totals.debit} /></td><td className="py-2 text-right"><Money value={s.totals.credit} /></td><td className="py-2 text-right"><Money value={s.closing} /></td></tr></tfoot>
          </table>
          {s.closing.startsWith('-') && <p className="text-sm text-muted-foreground">Số dư âm: đối tác đã trả trước (tiền thu nhiều hơn hoá đơn trong sao kê).</p>}
          <div className="hidden print:block"><SignatureBlock roles={['Xác nhận của đối tác', 'Kế toán công nợ', 'Kế toán trưởng']} /></div>
        </article>
      )}
    </div>
  );
}
