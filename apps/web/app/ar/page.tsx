import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm } from '@/components/pms/filter-form';
import { DateInput } from '@/components/pms/date-input';
import { EXPOSURE_STATUS_LABEL, fmtDateTime, hasRooms, type ExposureStatus } from '@lc/shared';
import Link from 'next/link';
import { FileSpreadsheet } from 'lucide-react';
import type { ArAccount, ArFxRevaluation, ArInvoiceRow, ArReceiptRow, ArStatement, ArUnlinkedReceipt, CityLedgerQueue, Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips, propertyShort } from '@/components/pms/property';
import { StatusBadge } from '@/components/pms/status';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { LinkTabs } from '@/components/ui/link-tabs';
import { dmy, vndShort } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { PrintButton } from '@/components/pms/print-button';
import { loadPrintHeader, PrintLetterhead, SignatureBlock } from '@/components/pms/print-document';
import { ExportButtons } from '@/components/pms/export-buttons';
import { AccountEdit, AdoptReceiptList, ApplyForm, CancelReceiptButton, CompanyForm, FxConvertButton, ReceiptForm, TransferTable, UnapplyButton } from './ar-client';

type SP = { tab?: string; agentId?: string; status?: string; property?: string; from?: string; to?: string; all?: string; asOf?: string };
/** số ngoại tệ kèm mã tiền: 1.234,5 USD */
const fx = (v: string | null, c: string) => (v === null ? '' : `${Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ${c}`);
const KIND: Record<string, string> = { TA: 'Đại lý', TO: 'Lữ hành', OTA: 'OTA', CORPORATE: 'Công ty' };
const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/** Công nợ phải thu theo hoá đơn: đối tác và hạn mức, hoá đơn, phiếu thu và cấn trừ, chuyển công nợ, sao kê. */
export default async function ArPage(props0: { searchParams: Promise<SP> }) {
  const sp = await props0.searchParams;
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
    ...(books ? [['fx', 'Tỷ giá, đánh giá lại']] : []),
    // Phase 146: dư nợ tính trên mọi cơ sở nên chỉ tài khoản cấp chuỗi (hoặc quản trị) xem
    ...((books || sales) && me.roles.some((r) => r.role === 'ADMIN' || (r.propertyId === null && ['ACCOUNTANT', 'MANAGER', 'SALES'].includes(r.role))) ? [['exposure', 'Hạn mức tín dụng tổng']] : []),
  ] as [string, string][];
  if (!tabs.length) return <EmptyState title="Phần công nợ dành cho kế toán, kinh doanh, lễ tân và quản lý" />;
  const tab = tabs.some(([k]) => k === sp.tab) ? sp.tab! : tabs[0][0];
  const href = (t: string) => `/ar?tab=${t}`;
  const accounts = books || sales ? await api<ArAccount[]>('/ar/accounts') : [];

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <PageHeader title="Công nợ phải thu" description="Mỗi lần chuyển công nợ từ folio sang đối tác tạo một hoá đơn công nợ. Phiếu thu cấn trừ vào từng hoá đơn, toàn phần hoặc một phần." />
        {(books || sales) && <Link href="/ar/dunning" className={`${ui.link} -ml-2`}>Tuổi nợ theo pháp nhân, nhắc nợ, khoá tín dụng</Link>}
      </div>
      <div className="print:hidden"><LinkTabs items={tabs.map(([k, label]) => ({ key: k, label, href: href(k) }))} active={tab} /></div>
      {tab === 'accounts' && <Accounts accounts={accounts} canEdit={books} canCreate={books || sales} />}
      {tab === 'invoices' && <Invoices accounts={accounts} sp={sp} canConvert={books} />}
      {tab === 'receipts' && <Receipts accounts={accounts} sp={sp} props={props.filter((p) => hasRooms(p.kind))} />}
      {tab === 'transfer' && <Transfer props={props.filter((p) => hasRooms(p.kind) && (me.roles.some((r) => r.propertyId === null) || me.roles.some((r) => r.propertyId === p.id)))} sp={sp} canAddPartner={books || sales} />}
      {tab === 'statement' && <Statement accounts={accounts} sp={sp} />}
      {tab === 'fx' && <FxRevaluation sp={sp} />}
      {tab === 'exposure' && <Exposure sp={sp} />}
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
              <tr><th className="px-3 py-2 font-medium">Đối tác</th><th className="px-3 py-2 font-medium">Loại</th><th className="px-3 py-2 text-right font-medium">Còn nợ</th><th className="px-3 py-2 text-right font-medium">Quá hạn</th><th className="px-3 py-2 text-right font-medium">Hạn mức</th><th className="px-3 py-2 font-medium">Hạn trả</th><th className="px-3 py-2 font-medium">Tiền tệ</th>{canEdit && <th><span className="sr-only">Thao tác</span></th>}</tr>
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
                  <td className="px-3 py-2">{a.billingCurrency}</td>
                  {canEdit && <td className="px-3 py-2"><AccountEdit id={a.id} creditLimit={a.creditLimit} paymentTermDays={a.paymentTermDays} billingCurrency={a.billingCurrency} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {canCreate && <AddSheet label="Thêm hồ sơ công ty"><CompanyForm /></AddSheet>}
      </div>
    </div>
  );
}

async function Invoices({ accounts, sp, canConvert }: { accounts: ArAccount[]; sp: SP; canConvert: boolean }) {
  const st = sp.status && ['OPEN', 'PAID', 'VOID'].includes(sp.status) ? sp.status : 'OPEN';
  const q = new URLSearchParams({ status: st, ...(sp.agentId ? { agentId: sp.agentId } : {}) });
  const rows = await api<ArInvoiceRow[]>(`/ar/invoices?${q}`);
  const today_ = today();
  return (
    <div className="space-y-3">
      <FilterForm className="flex flex-wrap items-end gap-3">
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
      </FilterForm>
      {rows.length === 0 ? <EmptyState title="Không có hoá đơn công nợ nào" /> : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Số</th><th className="px-3 py-2 font-medium">Ngày</th><th className="px-3 py-2 font-medium">Hạn</th><th className="px-3 py-2 font-medium max-lg:min-w-[10rem]">Đối tác</th><th className="px-3 py-2 font-medium max-lg:min-w-[9rem]">Khách</th><th className="px-3 py-2 text-right font-medium">Số tiền</th><th className="px-3 py-2 text-right font-medium">Còn lại</th><th className="px-3 py-2 font-medium">Trạng thái</th></tr></thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id} className="border-t">
                  <td className="px-3 py-2 tabular-nums">{i.invoiceNo}</td>
                  <td className="px-3 py-2 tabular-nums">{dmy(i.issueDate)}</td>
                  <td className={cn('px-3 py-2 tabular-nums', i.status === 'OPEN' && i.dueDate.slice(0, 10) < today_ && 'text-destructive')}>{dmy(i.dueDate)}</td>
                  <td className="px-3 py-2">{i.agent.name}</td>
                  <td className="px-3 py-2">{i.reservationId ? <Link className="underline" href={`/reservations/${i.reservationId}`}>{i.guestName}</Link> : i.guestName}<div className="whitespace-nowrap text-xs text-muted-foreground">{propertyShort(i.propertyId)}</div></td>
                  <td className="px-3 py-2 text-right"><Money value={i.amount} />{i.currency !== 'VND' && <div className="whitespace-nowrap text-xs text-muted-foreground">{fx(i.foreignAmount, i.currency)} × {Number(i.invoicedFxRate).toLocaleString('vi-VN')}</div>}</td>
                  <td className="px-3 py-2 text-right"><Money value={i.open} />{i.currency !== 'VND' && i.status === 'OPEN' && <div className="whitespace-nowrap text-xs text-muted-foreground">còn {fx(i.foreignOpen, i.currency)}</div>}{i.allocations.length > 0 && <div className="text-xs text-muted-foreground">{i.allocations.map((a) => a.receipt.receiptNo).join(', ')}</div>}</td>
                  <td className="px-3 py-2"><StatusBadge status={i.status === 'OPEN' ? 'UNPAID' : i.status === 'VOID' ? 'CANCELLED' : 'PAID'} />{canConvert && i.status === 'OPEN' && i.currency === 'VND' && i.allocations.length === 0 && <div className="mt-1"><FxConvertButton id={i.id} invoiceNo={i.invoiceNo} amount={i.amount} /></div>}</td>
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
  const [receipts, open, unlinked] = await Promise.all([
    api<ArReceiptRow[]>(`/ar/receipts${agentId ? `?agentId=${agentId}` : ''}`),
    agentId ? api<ArInvoiceRow[]>(`/ar/invoices?agentId=${agentId}&status=OPEN`) : Promise.resolve([] as ArInvoiceRow[]),
    api<ArUnlinkedReceipt[]>('/ar/unlinked-receipts'),
  ]);
  const day = today();
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-3">
        <FilterForm className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="tab" value="receipts" />
          <label className="text-xs text-muted-foreground">Đối tác
            <select name="agentId" defaultValue={agentId ?? ''} className={cn(ui.input, 'w-64')}>
              <option value="">Tất cả</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.outstanding !== '0' ? ` · nợ ${Number(a.outstanding).toLocaleString('vi-VN')}` : ''}</option>)}
            </select>
          </label>
        </FilterForm>
        {!agentId && <p className="text-sm text-muted-foreground">Chọn một đối tác để cấn trừ phiếu thu vào hoá đơn còn nợ.</p>}
        {unlinked.length > 0 && (
          <section className="space-y-2 rounded-xl border border-warning/40 bg-warning/5 p-4" aria-label="Khoản thu ghi ở Kế toán chưa gắn phiếu thu">
            <h2 className="text-sm font-semibold">Khoản thu ghi ở Kế toán chưa gắn phiếu thu: {unlinked.length} khoản, <Money value={unlinked.reduce((a, x) => a + BigInt(x.amount), 0n).toString()} /></h2>
            <p className="text-sm text-muted-foreground">Các khoản này đã ghi giảm phải thu (Có 131) trên sổ cái nhưng chưa cấn hoá đơn công nợ nào, nên hoá đơn vẫn tính là còn nợ ở hạn mức, nhắc nợ và sao kê. Bấm Nhận thành phiếu thu ở từng khoản để cấn hoá đơn. Phần mềm không tự nhận khoản nào.</p>
            <AdoptReceiptList rows={unlinked.map((x) => ({ glEntryId: x.glEntryId, voucherNo: x.voucherNo, date: x.date, propertyId: x.propertyId, method: x.method, amount: x.amount, description: x.description, createdBy: x.createdBy, agent: x.agent.name }))} />
          </section>
        )}
        {receipts.length === 0 ? <EmptyState title="Chưa có phiếu thu công nợ" /> : (
          <ul className="space-y-3">
            {receipts.map((r) => (
              <li key={r.id} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium"><span className="tabular-nums">{r.receiptNo}</span> · {r.agent.name}{r.cancelled && <Badge variant="destructive" className="ml-2 align-middle">Đã huỷ</Badge>}</span>
                  <span className="tabular-nums">{dmy(r.date)} · {r.method === 'CASH' ? 'Tiền mặt' : 'Ngân hàng'} · <Money value={r.amount} />{r.currency !== 'VND' && <> ({fx(r.foreignAmount, r.currency)} × {Number(r.settledFxRate).toLocaleString('vi-VN')})</>}</span>
                </div>
                {r.description && <p className="text-muted-foreground">{r.description}</p>}
                {r.cancelled && <p className="text-xs text-muted-foreground">Chứng từ đảo <span className="tabular-nums">{r.cancelled.voucherNo}</span> ngày {dmy(r.cancelled.date)}{r.cancelled.by ? `, ${r.cancelled.by} lập` : ''}. Tiền của phiếu không còn tính vào công nợ của đối tác.</p>}
                {r.needsUnapply && (
                  <Alert variant="warning" title="Chứng từ của phiếu này đã bị đảo ở Kế toán nhưng hoá đơn vẫn ghi đã thu">
                    Sổ cái đã ghi nợ lại cho đối tác, còn hoá đơn bên dưới vẫn tính là đã thu. Gỡ cấn trừ để hoá đơn mở lại, hạn mức và nhắc nợ tính đúng.
                    <div className="mt-1"><CancelReceiptButton id={r.id} receiptNo={r.receiptNo} receiptDate={r.date.slice(0, 10)} today={day} allocations={r.allocations.filter((a) => !a.unappliedAt).length} finishOnly /></div>
                  </Alert>
                )}
                {r.allocations.length > 0 && (
                  <ul className="divide-y rounded-md border">
                    {r.allocations.map((a) => (
                      <li key={a.id} className={cn('flex items-center justify-between gap-2 px-3 py-1.5', a.unappliedAt && 'text-muted-foreground line-through')}>
                        <span>Cấn trừ {a.invoice.invoiceNo}{a.foreignAmount && <span className="text-muted-foreground"> · {fx(a.foreignAmount, r.currency)}</span>}{a.fxDiff !== '0' && <span className={cn('ml-1 text-xs', a.fxDiff.startsWith('-') ? 'text-destructive' : 'text-success')}>{a.fxDiff.startsWith('-') ? 'lỗ' : 'lãi'} tỷ giá <Money value={a.fxDiff.replace('-', '')} /></span>}</span>
                        <span className="flex items-center gap-3"><Money value={a.receiptAmount ?? a.amount} />{!a.unappliedAt && !r.cancelled && <UnapplyButton id={a.id} />}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {!r.cancelled && <div className="flex justify-between text-xs text-muted-foreground"><span>Đã cấn trừ <Money value={r.applied} /></span><span>Chưa cấn trừ <Money value={r.unapplied} />{r.currency !== 'VND' && <> ({fx(r.foreignUnapplied, r.currency)})</>}</span></div>}
                {agentId && r.unapplied !== '0' && (() => {
                  const same = open.filter((i) => i.currency === r.currency);
                  if (!same.length) return r.currency !== 'VND' && open.length > 0 ? <p className={ui.empty}>Không có hoá đơn {r.currency} nào còn nợ để cấn trừ phiếu này.</p> : null;
                  return r.currency === 'VND'
                    ? <ApplyForm receiptId={r.id} free={r.unapplied} invoices={same.map((i) => ({ id: i.id, label: `${i.invoiceNo} · ${i.guestName ?? ''} · còn ${Number(i.open).toLocaleString('vi-VN')}`, open: i.open }))} />
                    : <ApplyForm receiptId={r.id} currency={r.currency} free={r.foreignUnapplied ?? '0'} invoices={same.map((i) => ({ id: i.id, label: `${i.invoiceNo} · ${i.guestName ?? ''} · còn ${fx(i.foreignOpen, i.currency)}`, open: i.foreignOpen ?? '0' }))} />;
                })()}
                {!r.cancelled && <CancelReceiptButton id={r.id} receiptNo={r.receiptNo} receiptDate={r.date.slice(0, 10)} today={day} allocations={r.allocations.filter((a) => !a.unappliedAt).length} />}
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
        <Link className={ui.link} href={`/ar?tab=transfer&property=${prop.id}${all ? '' : '&all=1'}`}>{all ? 'Chỉ khách đến hạn trả phòng' : 'Xem tất cả khách đang ở'}</Link>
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
      <form className="flex flex-wrap items-end gap-3 print:hidden">
        <input type="hidden" name="tab" value="statement" />
        <label className="text-xs text-muted-foreground">Đối tác
          <select name="agentId" defaultValue={agentId ?? ''} className={cn(ui.input, 'w-64')}>
            <option value="" disabled>Chọn đối tác</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="w-36 text-xs text-muted-foreground">Từ ngày<DateInput name="from" defaultValue={from} className={ui.input} /></label>
        <label className="w-36 text-xs text-muted-foreground">Đến ngày<DateInput name="to" defaultValue={to} className={ui.input} /></label>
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
          <div className="overflow-x-auto"><table className="w-full text-sm">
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
          </table></div>
          {s.closing.startsWith('-') && <p className="text-sm text-muted-foreground">Số dư âm: đối tác đã trả trước (tiền thu nhiều hơn hoá đơn trong sao kê).</p>}
          <div className="hidden print:block"><SignatureBlock roles={['Xác nhận của đối tác', 'Kế toán công nợ', 'Kế toán trưởng']} /></div>
        </article>
      )}
    </div>
  );
}

/** Phase 141: đánh giá lại số dư công nợ ngoại tệ theo tỷ giá kế toán nhập cho ngày chọn. Chỉ để đối chiếu, không ghi sổ. */
async function FxRevaluation({ sp }: { sp: SP }) {
  const asOf = sp.asOf && /^\d{4}-\d{2}-\d{2}$/.test(sp.asOf) ? sp.asOf : today();
  const r = await api<ArFxRevaluation>(`/ar/fx-revaluation?asOf=${asOf}`);
  const sum = (k: 'gain' | 'loss') => r.totals.reduce((a, t) => a + BigInt(t[k]), 0n).toString();
  return (
    <div className="space-y-3">
      <FilterForm className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value="fx" />
        <label className="text-xs text-muted-foreground">Ngày đánh giá<div className="w-36"><DateInput name="asOf" defaultValue={asOf} className={ui.input} /></div></label>
        <ExportButtons className="ml-auto" href={`/ar/fx-revaluation.xlsx?asOf=${asOf}`} />
      </FilterForm>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Lãi tỷ giá đã thực hiện từ đầu năm" value={<Money value={r.realizedYtd} />} />
        <Stat label="Lãi chưa thực hiện" value={<Money value={sum('gain')} />} />
        <Stat label="Lỗ chưa thực hiện" value={<Money value={sum('loss')} />} />
        <Stat label="Tỷ giá cuối kỳ" value={<span className="text-sm">{r.totals.length ? r.totals.map((t) => `${t.currency} ${t.closingRate ? Number(t.closingRate).toLocaleString('vi-VN') : 'chưa có'}`).join(' · ') : 'Không có số dư ngoại tệ'}</span>} />
      </div>
      {r.totals.some((t) => t.missingRate) && <Alert variant="destructive">Chưa có tỷ giá {r.totals.filter((t) => t.missingRate).map((t) => t.currency).join(', ')} cho ngày {dmy(asOf)} hoặc 7 ngày trước đó: nhập ở <Link className="underline" href="/rates?tab=fx">Giá, tỷ giá</Link>.</Alert>}
      {r.rows.length === 0 ? <EmptyState title="Không có hoá đơn hay tiền thu ngoại tệ nào còn số dư" /> : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Chứng từ</th><th className="px-3 py-2 font-medium">Đối tác</th><th className="px-3 py-2 font-medium">Ngày</th><th className="px-3 py-2 text-right font-medium">Số dư ngoại tệ</th><th className="px-3 py-2 text-right font-medium">Tỷ giá ghi sổ</th><th className="px-3 py-2 text-right font-medium">Số dư VND</th><th className="px-3 py-2 text-right font-medium">Tỷ giá cuối kỳ</th><th className="px-3 py-2 text-right font-medium">Lãi (+) / lỗ (−)</th></tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.id} className="border-t">
                  <td className="px-3 py-2"><span className="tabular-nums">{x.no}</span><div className="text-xs text-muted-foreground">{x.kind === 'INVOICE' ? 'Hoá đơn còn phải thu' : 'Tiền thu chưa cấn trừ'}</div></td>
                  <td className="px-3 py-2">{x.agent}</td>
                  <td className="px-3 py-2 tabular-nums">{dmy(x.date)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fx(x.openForeign, x.currency)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{Number(x.bookRate).toLocaleString('vi-VN')}</td>
                  <td className="px-3 py-2 text-right"><Money value={x.openVnd} /></td>
                  <td className="px-3 py-2 text-right tabular-nums">{x.closingRate ? Number(x.closingRate).toLocaleString('vi-VN') : '—'}</td>
                  <td className={cn('px-3 py-2 text-right', x.diff?.startsWith('-') ? 'text-destructive' : x.diff && x.diff !== '0' ? 'text-success' : '')}>{x.diff === null ? '—' : <Money value={x.diff} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-2xs text-muted-foreground">Chênh lệch đã thực hiện ghi ngay khi cấn trừ (lãi 515, lỗ 635). Bảng này chỉ tính chênh lệch chưa thực hiện để kế toán đối chiếu cuối kỳ; việc ghi TK 413 theo Thông tư 99/2025 do kế toán trưởng quyết định, phần mềm không tự ghi.</p>
    </div>
  );
}

type ExposureRow = {
  id: string; code: string; name: string; kind: string; limit: string | null; ar: string; inHouse: string; future: string; total: string;
  available: string | null; usedBp: number | null; status: ExposureStatus; override: { until: string; reason: string | null } | null; reservations: number;
};
type ExposureDetail = {
  agent: { id: string; name: string; creditLimit: string | null; creditOverrideUntil: string | null; creditOverrideReason: string | null };
  outstanding: string; unapplied: string; total: string; status: ExposureStatus;
  reservations: { id: string; code: string; status: string; property: string; guest: string; checkIn: string; checkOut: string; unpostedNights: number; unpostedValue: string; folioBalance: string; inHouse: string; future: string }[];
};
const EXPOSURE_VARIANT: Record<ExposureStatus, 'destructive' | 'warning' | 'success' | 'outline'> = { OVER: 'destructive', WARN: 'warning', OK: 'success', NO_LIMIT: 'outline' };

/** Phase 146: dư nợ tín dụng tổng của từng đối tác trên mọi cơ sở = công nợ chưa thu + khách đang ở + đặt phòng sắp tới */
async function Exposure({ sp }: { sp: SP }) {
  let r: { warnPct: number; items: ExposureRow[] };
  try {
    r = await api<{ warnPct: number; items: ExposureRow[] }>('/ar/credit-exposure');
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được dư nợ tín dụng.'}</Alert>;
  }
  const sel = sp.agentId && r.items.some((x) => x.id === sp.agentId) ? sp.agentId : null;
  const d = sel ? await api<ExposureDetail>(`/ar/accounts/${sel}/exposure`).catch(() => null) : null;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Đối tác có hạn mức: dư nợ tổng vượt hạn mức thì không nhận đặt phòng trả sau mới (lễ tân, kinh doanh, đặt theo hợp đồng). Mở lại bằng cách thu cọc trên đặt phòng,
        thu nợ / nhận tiền đối tác nộp trước, hoặc quản trị cho vượt có thời hạn ở trang nhắc nợ. Cảnh báo khi dùng từ {r.warnPct}% hạn mức.
      </p>
      {r.items.length === 0 ? (
        <EmptyState title="Chưa có đối tác nào đặt hạn mức hoặc có dư nợ" />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr><th className="px-3 py-2">Đối tác</th><th className="px-3 py-2 text-right">Hạn mức</th><th className="px-3 py-2 text-right">Công nợ chưa thu</th><th className="px-3 py-2 text-right">Khách đang ở</th><th className="px-3 py-2 text-right">Đặt phòng sắp tới</th><th className="px-3 py-2 text-right">Dư nợ tổng</th><th className="w-40 px-3 py-2">Đã dùng</th><th className="px-3 py-2">Trạng thái</th></tr>
            </thead>
            <tbody>
              {r.items.map((a) => (
                <tr key={a.id} className={cn('border-t border-border', sel === a.id && 'bg-muted/40')}>
                  <td className="px-3 py-2"><Link className="font-medium underline-offset-2 hover:underline" href={`/ar?tab=exposure&agentId=${a.id}`}>{a.name}</Link><div className="text-xs text-muted-foreground">{a.code} · {KIND[a.kind] ?? a.kind} · {a.reservations} đặt phòng</div></td>
                  <td className="px-3 py-2 text-right tabular-nums">{a.limit === null ? '–' : <Money value={a.limit} />}</td>
                  <td className="px-3 py-2 text-right tabular-nums"><Money value={a.ar} /></td>
                  <td className="px-3 py-2 text-right tabular-nums"><Money value={a.inHouse} /></td>
                  <td className="px-3 py-2 text-right tabular-nums"><Money value={a.future} /></td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums"><Money value={a.total} /></td>
                  <td className="px-3 py-2">
                    {a.usedBp === null ? '–' : (
                      <span className="flex items-center gap-2">
                        <span className="h-2 flex-1 rounded-full bg-muted"><span className={cn('block h-2 rounded-full', a.status === 'OVER' ? 'bg-destructive' : a.status === 'WARN' ? 'bg-warning' : 'bg-success')} style={{ width: `${Math.min(100, a.usedBp / 100)}%` }} /></span>
                        <span className="w-12 text-right text-xs tabular-nums">{Math.round(a.usedBp / 100)}%</span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={EXPOSURE_VARIANT[a.status]}>{EXPOSURE_STATUS_LABEL[a.status]}</Badge>
                    {a.override && <div className="text-xs text-muted-foreground">Cho vượt đến {fmtDateTime(a.override.until)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d && (
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-semibold">{d.agent.name}: đặt phòng đang tính vào dư nợ</h2>
          <p className="text-xs text-muted-foreground">Hoá đơn công nợ chưa thu {vndShort(d.outstanding)}, tiền đối tác nộp chưa cấn trừ {vndShort(d.unapplied)}. Đặt phòng sắp tới tính tiền phòng các đêm chưa ghi (từ ngày kinh doanh), trừ tiền cọc đã thu trên folio.</p>
          {d.reservations.length === 0 ? <p className={ui.empty}>Không có đặt phòng đã xác nhận hoặc đang ở.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 pr-3">Đặt phòng</th><th className="py-1 pr-3">Cơ sở</th><th className="py-1 pr-3">Ngày ở</th><th className="py-1 pr-3 text-right">Đêm chưa ghi</th><th className="py-1 pr-3 text-right">Số dư folio</th><th className="py-1 pr-3 text-right">Đang ở</th><th className="py-1 text-right">Sắp tới</th></tr></thead>
                <tbody>
                  {d.reservations.map((x) => (
                    <tr key={x.id} className="border-t border-border">
                      <td className="py-1 pr-3"><Link className="underline-offset-2 hover:underline" href={`/reservations/${x.id}`}>{x.code}</Link> <span className="text-xs text-muted-foreground">{x.guest}</span></td>
                      <td className="py-1 pr-3">{x.property}</td>
                      <td className="py-1 pr-3 tabular-nums">{dmy(x.checkIn)} – {dmy(x.checkOut)}</td>
                      <td className="py-1 pr-3 text-right tabular-nums">{x.unpostedNights}</td>
                      <td className="py-1 pr-3 text-right tabular-nums"><Money value={x.folioBalance} /></td>
                      <td className="py-1 pr-3 text-right tabular-nums"><Money value={x.inHouse} /></td>
                      <td className="py-1 text-right tabular-nums"><Money value={x.future} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
