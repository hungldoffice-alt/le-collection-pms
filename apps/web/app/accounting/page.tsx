import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { PageNav, pageOf } from '@/components/pms/page-nav';
import { fmtDate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import Link from 'next/link';
import { vnd, type GlEntryRow, type LedgerAccountRow, type LedgerBook, type Me, type PeriodRow, type Property, type TrialBalance } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { foldText } from '@/lib/front-desk';
import { AccountForm, EntrySheet, JournalList, PeriodActions } from './accounting-client';
import { Partners, Purchases } from './payables';
import { Statements, VatReturn } from './statements';
import { ExportButtons } from '@/components/pms/export-buttons';

const TABS = [['journal', 'Nhật ký chung'], ['ledger', 'Sổ cái / sổ quỹ'], ['partners', 'Công nợ'], ['purchases', 'Mua vào'], ['tb', 'Cân đối phát sinh'], ['fs', 'Báo cáo tài chính'], ['vat', 'Thuế GTGT'], ['periods', 'Khoá sổ'], ['accounts', 'Hệ thống tài khoản']] as const;
const JOURNAL_PAGE = 25;
const TYPE_VI: Record<string, string> = { PT: 'Phiếu thu', PC: 'Phiếu chi', BC: 'Báo có', BN: 'Báo nợ', NA: 'Kiểm toán đêm', KC: 'Kết chuyển', TH: 'Tổng hợp' };
const dmy = (s: string | null | undefined) => fmtDate(s);
const n = (s: string) => (s === '0' ? '' : vnd(s));
const thisMonth = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
const monthEnd = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);

/** Sổ kế toán pháp lý theo Thông tư 99/2025 (hình thức Nhật ký chung). */
export default async function AccountingPage(
  props0: { searchParams: Promise<{ tab?: string; from?: string; to?: string; account?: string; property?: string; view?: string; partnerType?: string; partnerId?: string; period?: string; page?: string; q?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const book = (r: { role: string }) => ['ADMIN', 'ACCOUNTANT', 'MANAGER'].includes(r.role);
  const chainWide = me.roles.some((r) => r.propertyId === null && book(r));
  const own = me.roles.filter((r) => r.propertyId && book(r)).map((r) => r.propertyId as string);
  if (!chainWide && !own.length) return <p>Sổ kế toán dành cho kế toán và quản lý.</p>;
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const tab = TABS.some(([k]) => k === searchParams.tab) ? (searchParams.tab as string) : 'journal';
  const m = thisMonth();
  const from = searchParams.from ?? `${m}-01`;
  const to = searchParams.to ?? monthEnd(m);
  const pid = searchParams.property ?? (chainWide ? '' : own[0]);
  const scopeProps = props.filter((p) => chainWide || own.includes(p.id));
  const q = (extra: Record<string, string> = {}) => new URLSearchParams({ tab, from, to, ...(pid ? { property: pid } : {}), ...(searchParams.account ? { account: searchParams.account } : {}), ...(tab === 'journal' && searchParams.q ? { q: searchParams.q } : {}), ...extra }).toString();
  const apiQs = (extra: Record<string, string> = {}) => new URLSearchParams({ from, to, ...(pid ? { propertyId: pid } : {}), ...extra }).toString();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Sổ kế toán</h1>
          <p className="text-sm text-muted-foreground">Chế độ kế toán doanh nghiệp theo Thông tư 99/2025/TT-BTC, hình thức Nhật ký chung. Chứng từ đã ghi không sửa, không xoá: sai thì lập chứng từ đảo.</p>
        </div>
        {tab !== 'periods' && tab !== 'accounts' && tab !== 'vat' && (
          <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="tab" value={tab} />
            {searchParams.account && <input type="hidden" name="account" value={searchParams.account} />}
            {searchParams.view && <input type="hidden" name="view" value={searchParams.view} />}
            <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border px-2 py-1.5">
              {chainWide && <option value="">Toàn công ty</option>}
              {scopeProps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></PropertyGate>
            <DateInput aria-label="Từ ngày" name="from" defaultValue={from} className="h-11 rounded-md border border-border px-2" />
            <DateInput aria-label="Đến ngày" name="to" defaultValue={to} className="h-11 rounded-md border border-border px-2" />
            {tab === 'journal' && <input type="search" name="q" defaultValue={searchParams.q ?? ''} aria-label="Tìm chứng từ" placeholder="Tìm số chứng từ, diễn giải" className="h-11 w-56 rounded-md border border-border bg-card px-3" />}
          </FilterForm>
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-b border-border">
        {TABS.map(([k, label]) => (
          <Link key={k} href={`/accounting?${new URLSearchParams({ tab: k, from, to, ...(pid ? { property: pid } : {}) })}`} className={cn('-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium', tab === k ? 'border-brand' : 'border-transparent text-muted-foreground')}>{label}</Link>
        ))}
      </div>
      {tab === 'journal' && <Journal qs={apiQs()} csv={`/accounting/export/journal?${apiQs()}`} props={scopeProps} names={Object.fromEntries(props.map((p) => [p.id, p.name]))} find={searchParams.q ?? ''} chainWide={chainWide} defaultProperty={pid} page={searchParams.page} pageHref={(n) => `/accounting?${q({ page: String(n) })}`} />}
      {tab === 'ledger' && <Ledger qs={apiQs({ account: searchParams.account ?? '111' })} account={searchParams.account ?? '111'} link={(a) => `/accounting?${q({ account: a })}`} csv={`/accounting/export/ledger?${apiQs({ account: searchParams.account ?? '111' })}`} />}
      {tab === 'partners' && <Partners from={from} to={to} pid={pid} account={['131', '331', '334', '3388', '1388', '141'].includes(searchParams.account ?? '') ? (searchParams.account as string) : '131'} view={searchParams.view ?? 'summary'} partnerType={searchParams.partnerType} partnerId={searchParams.partnerId} link={(x) => `/accounting?${new URLSearchParams({ tab: 'partners', from, to, ...(pid ? { property: pid } : {}), ...x })}`} props={scopeProps} chainWide={chainWide} />}
      {tab === 'purchases' && <Purchases from={from} to={to} pid={pid} props={scopeProps} chainWide={chainWide} />}
      {tab === 'fs' && <Statements from={from} to={to} pid={pid} view={searchParams.view === 'b02' ? 'b02' : 'b01'} link={(x) => `/accounting?${new URLSearchParams({ tab: 'fs', from, to, ...(pid ? { property: pid } : {}), ...x })}`} />}
      {tab === 'vat' && <VatReturn period={/^\d{4}-((0[1-9]|1[0-2])|Q[1-4])$/.test(searchParams.period ?? '') ? (searchParams.period as string) : m} link={(x) => `/accounting?${new URLSearchParams({ tab: 'vat', ...x })}`} canFile={chainWide} isAdmin={isAdmin} />}
      {tab === 'tb' && <Tb qs={apiQs()} csv={`/accounting/export/trial-balance?${apiQs()}`} ledgerLink={(a) => `/accounting?${q({ tab: 'ledger', account: a })}`} />}
      {tab === 'periods' && <Periods canClose={chainWide} isAdmin={isAdmin} />}
      {tab === 'accounts' && <Accounts canEdit={chainWide} />}
    </div>
  );
}

async function Journal({ qs, csv, props, names, find, chainWide, defaultProperty, page: rawPage, pageHref }: { qs: string; csv: string; props: Property[]; names: Record<string, string>; find: string; chainWide: boolean; defaultProperty: string; page?: string; pageHref: (n: number) => string }) {
  const [every, accounts, count] = await Promise.all([api<GlEntryRow[]>(`/accounting/journal?${qs}`), api<LedgerAccountRow[]>('/accounting/accounts'), api<{ total: number }>(`/accounting/journal/count?${qs}`).catch(() => null)]);
  // Máy chủ trả tối đa 2.000 chứng từ đầu của kỳ cho màn hình. Khi kỳ có nhiều hơn thì nói rõ, không để người xem tưởng đã đủ.
  const missing = count && count.total > every.length ? count.total : 0;
  // Rà giao diện 26/12: mỗi chứng từ một dòng, mỗi trang 25 chứng từ, tìm theo số chứng từ hoặc diễn giải. Tải CSV vẫn đủ cả khoảng ngày.
  const key = foldText(find.trim());
  const all = key ? every.filter((e) => foldText(`${e.voucherNo} ${e.description} ${e.counterparty ?? ''}`).includes(key)) : every;
  const page = pageOf(rawPage, all.length, JOURNAL_PAGE);
  const entries = all.slice((page - 1) * JOURNAL_PAGE, page * JOURNAL_PAGE);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{key ? `${all.length} trên ${every.length} chứng từ khớp "${find.trim()}"` : `${all.length} chứng từ`}</span>
        <span className="flex flex-wrap items-center gap-2"><ExportButtons href={csv} csv csvLabel="CSV (MISA)" /><EntrySheet accounts={accounts.filter((a) => a.isPostable && a.isActive)} props={props} chainWide={chainWide} defaultProperty={defaultProperty} /></span>
      </div>
      {missing > 0 && <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm" data-testid="journal-truncated">Kỳ này có {missing.toLocaleString('vi-VN')} chứng từ, màn hình chỉ tải {every.length.toLocaleString('vi-VN')} chứng từ đầu nên ô tìm cũng chỉ tìm trong phần đó. Thu hẹp khoảng ngày để xem phần còn lại, hoặc tải file để có đủ.</p>}
      <JournalList entries={entries} names={names} showProp={!defaultProperty} />
      <PageNav total={all.length} page={page} size={JOURNAL_PAGE} href={pageHref} unit="chứng từ" />
    </div>
  );
}

async function Ledger({ qs, account, link, csv }: { qs: string; account: string; link: (a: string) => string; csv: string }) {
  const [b, accounts] = await Promise.all([api<LedgerBook>(`/accounting/ledger?${qs}`), api<LedgerAccountRow[]>('/accounting/accounts')]);
  const quick = ['111', '112', '131', '331', '3388', '33311', '334', '511', '642'];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {quick.map((a) => <Link key={a} href={link(a)} className={cn('inline-flex min-h-11 items-center rounded-full border px-3 text-sm tabular-nums', a === account ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{a}</Link>)}
        <FilterForm className="flex min-w-0 max-w-full gap-1"><select aria-label="Tài khoản" name="account" defaultValue={account} className="h-11 min-w-0 max-w-full rounded-md border border-border px-2 text-sm">{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select><input type="hidden" name="tab" value="ledger" /></FilterForm>
        <ExportButtons className="ml-auto" href={csv} csv csvLabel="CSV (MISA)" />
      </div>
      <h2 className="font-medium">{account.startsWith('111') ? 'Sổ quỹ tiền mặt / ' : ''}Sổ cái TK {b.account.code} – {b.account.name}</h2>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Ngày</th><th>Số CT</th><th className="max-lg:min-w-[12rem]">Diễn giải</th><th>TK</th><th>Đối ứng</th><th className="text-right">Nợ</th><th className="text-right">Có</th><th className="px-3 text-right">Số dư</th></tr></thead>
          <tbody>
            <tr className="border-t border-border font-medium"><td className="px-3 py-1.5" colSpan={7}>Số dư đầu kỳ</td><td className="px-3 text-right tabular-nums">{vnd(b.opening)}</td></tr>
            {b.rows.map((r, i) => (
              <tr key={i} className="border-t border-border">
                <td className="px-3 py-1 text-xs">{dmy(r.date)}</td><td className="font-mono text-xs">{r.voucherNo}</td><td className="text-xs">{r.description}</td><td className="font-mono text-xs">{r.account}</td><td className="font-mono text-xs">{r.contra.join(', ')}</td>
                <td className="text-right tabular-nums">{n(r.debit)}</td><td className="text-right tabular-nums">{n(r.credit)}</td><td className="px-3 text-right tabular-nums">{vnd(r.balance)}</td>
              </tr>
            ))}
            {b.truncated && <tr className="border-t border-border bg-warning/10"><td className="px-3 py-2 text-sm" colSpan={8} data-testid="book-truncated">Kỳ này có {(b.total ?? 0).toLocaleString('vi-VN')} dòng, màn hình hiện {b.rows.length.toLocaleString('vi-VN')} dòng đầu. Cộng phát sinh và số dư cuối kỳ bên dưới đã tính trên toàn bộ dòng. Bấm tải file để có đủ từng dòng, hoặc thu hẹp khoảng ngày.</td></tr>}
            <tr className="border-t-2 border-border font-medium"><td className="px-3 py-1.5" colSpan={5}>Cộng phát sinh</td><td className="text-right tabular-nums">{vnd(b.totals.debit)}</td><td className="text-right tabular-nums">{vnd(b.totals.credit)}</td><td /></tr>
            <tr className="font-semibold"><td className="px-3 py-1.5" colSpan={7}>Số dư cuối kỳ ({b.account.normalSide === 'DEBIT' ? 'dư Nợ' : 'dư Có'})</td><td className="px-3 text-right tabular-nums">{vnd(b.closing)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function Tb({ qs, csv, ledgerLink }: { qs: string; csv: string; ledgerLink: (a: string) => string }) {
  const t = await api<TrialBalance>(`/accounting/trial-balance?${qs}`);
  const ok = t.totals.period.debit === t.totals.period.credit && t.totals.closing.debit === t.totals.closing.credit;
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm"><span className={ok ? 'text-success' : 'text-destructive'}>{ok ? 'Cân: tổng Nợ = tổng Có' : 'Không cân, cần kiểm tra'}</span><ExportButtons href={csv} csv csvLabel="CSV (MISA)" /></div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr><th className="px-3 py-2 text-left" rowSpan={2}>Số hiệu</th><th className="max-lg:min-w-[13rem] text-left" rowSpan={2}>Tên tài khoản</th><th colSpan={2}>Số dư đầu kỳ</th><th colSpan={2}>Phát sinh trong kỳ</th><th colSpan={2} className="px-3">Số dư cuối kỳ</th></tr>
            <tr>{['Nợ', 'Có', 'Nợ', 'Có', 'Nợ', 'Có'].map((h, i) => <th key={i} className="px-2 text-right font-normal">{h}</th>)}</tr>
          </thead>
          <tbody>
            {t.lines.map((l) => (
              <tr key={l.code} className={cn('border-t border-border', l.level === 1 && 'font-medium')}>
                <td className="px-3 py-1 font-mono text-xs"><Link href={ledgerLink(l.code)} className="hover:underline">{l.code}</Link></td>
                <td className={cn('text-xs', l.level > 1 && 'pl-4 text-muted-foreground')}>{l.name}</td>
                {[l.opening.debit, l.opening.credit, l.period.debit, l.period.credit, l.closing.debit, l.closing.credit].map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{n(v)}</td>)}
              </tr>
            ))}
            <tr className="border-t-2 border-border font-semibold"><td className="px-3 py-2" colSpan={2}>Tổng cộng</td>{[t.totals.opening.debit, t.totals.opening.credit, t.totals.period.debit, t.totals.period.credit, t.totals.closing.debit, t.totals.closing.credit].map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{vnd(v)}</td>)}</tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function Periods({ canClose, isAdmin }: { canClose: boolean; isAdmin: boolean }) {
  const periods = await api<PeriodRow[]>('/accounting/periods');
  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-sm text-muted-foreground">Khoá sổ tháng khi mọi cơ sở đã chạy kiểm toán đêm qua hết tháng và các tháng trước đã khoá. Hệ thống kết chuyển doanh thu, chi phí sang TK 911 và lãi/lỗ sang TK 4212, sau đó chặn mọi bút toán có ngày trong tháng. Chỉ quản trị viên mở lại được.</p>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr className="border-b border-border"><th className="py-2">Tháng</th><th>Chứng từ</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>
          {periods.map((p) => (
            <tr key={p.month} className="border-b border-border">
              <td className="py-2">{p.month.slice(5)}/{p.month.slice(0, 4)}</td>
              <td>{p.entries}</td>
              <td>{p.status === 'CLOSED' ? <span className="text-success">Đã khoá · {p.closedBy}</span> : 'Đang mở'}</td>
              <td className="text-right"><PeriodActions month={p.month} status={p.status} canClose={canClose} isAdmin={isAdmin} /></td>
            </tr>
          ))}
          {periods.length === 0 && <tr><td colSpan={4} className="py-4 text-muted-foreground">Chưa có chứng từ nào.</td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}

async function Accounts({ canEdit }: { canEdit: boolean }) {
  const accounts = await api<LedgerAccountRow[]>('/accounting/accounts');
  const depth = (a: LedgerAccountRow) => (a.code.length <= 3 ? 0 : a.code.length === 4 ? 1 : 2);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr className="border-b border-border"><th className="py-2">Số hiệu</th><th>Tên tài khoản</th><th>Số dư</th><th>Ghi chú</th></tr></thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.code} className="border-b border-border">
              <td className="py-1 font-mono text-xs" style={{ paddingLeft: depth(a) * 16 }}>{a.code}</td>
              <td className={cn(depth(a) === 0 && 'font-medium')}>{a.name}</td>
              <td className="text-xs">{a.normalSide === 'DEBIT' ? 'Nợ' : 'Có'}</td>
              <td className="text-xs text-muted-foreground">{!a.isPostable ? 'tổng hợp' : ''}{a.isCustom ? ' chi tiết của công ty' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {canEdit && <AccountForm accounts={accounts} />}
    </div>
  );
}
