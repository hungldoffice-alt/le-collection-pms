import { ChipsGate } from '@/components/pms/chips-gate';
import Link from 'next/link';
import type { AllocationPreview, AllocationRuleRow, AssetRow, DepreciationPreview, DepreciationRun, JournalHistoryRow, JournalTemplateRow, Me, Property, Supplier } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BASIS_VI, KIND_VI, STATUS_VI } from './labels';
import { AssetDialog, DisposeDialog, EditAssetDialog, PostTemplateDialog, ReverseRunButton, RuleDialog, RunDepreciationButton, RunRuleButton, TemplateDialog, TransferDialog } from './assets-client';
import { ui } from '@/lib/ui';

const TABS = [
  ['list', 'Tài sản'],
  ['depreciation', 'Khấu hao, phân bổ'],
  ['templates', 'Bút toán mẫu'],
  ['allocation', 'Phân bổ chi phí chung'],
] as const;
type Tab = (typeof TABS)[number][0];
type SP = { tab?: string; property?: string; status?: string; period?: string };
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const shiftMonth = (p: string, n: number) => {
  const i = Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

/** Tài sản (theo Smile BO): TSCĐ, CCDC, chi phí trả trước; khấu hao / phân bổ tự động theo tháng; bút toán mẫu; phân bổ chi phí chung cho cơ sở */
export default async function AssetsPage(props0: { searchParams: Promise<SP> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const canEdit = me.roles.some((r) => ['ADMIN', 'ACCOUNTANT', 'MANAGER'].includes(r.role));
  const chain = me.roles.some((r) => r.propertyId === null && ['ADMIN', 'ACCOUNTANT', 'MANAGER'].includes(r.role));
  const tab: Tab = (TABS.some(([k]) => k === sp.tab) ? sp.tab : 'list') as Tab;
  const pid = props.some((p) => p.id === sp.property) ? sp.property! : '';
  const today = (props.find((p) => p.id === pid) ?? props[0])?.businessDate.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const period = sp.period && PERIOD.test(sp.period) ? sp.period : today.slice(0, 7);
  const href = (patch: Partial<SP>) => `/assets?${new URLSearchParams(Object.entries({ tab, property: pid, status: sp.status, period: sp.period, ...patch }).filter(([, v]) => v) as [string, string][])}`;
  const pname = (id: string | null) => (id ? (props.find((p) => p.id === id)?.name ?? id) : 'Cấp công ty');

  const PropertyChips = (
    <ChipsGate sample="?property=x"><div className="flex flex-wrap items-center gap-2 text-sm">
      <Link href={href({ property: '' })} className={cn('rounded-full border px-3 py-1', !pid && 'border-primary bg-primary text-primary-foreground')}>Tất cả cơ sở</Link>
      {props.map((p) => <Link key={p.id} href={href({ property: p.id })} className={cn('rounded-full border px-3 py-1', pid === p.id && 'border-primary bg-primary text-primary-foreground')}>{p.name}</Link>)}
    </div></ChipsGate>
  );
  const PeriodNav = (
    <div className="flex items-center gap-2 text-sm">
      <Link className="rounded-md border px-3 py-1" href={href({ period: shiftMonth(period, -1) })}>Tháng trước</Link>
      <span className="font-medium tabular-nums">Tháng {period.slice(5)}/{period.slice(0, 4)}</span>
      <Link className="rounded-md border px-3 py-1" href={href({ period: shiftMonth(period, 1) })}>Tháng sau</Link>
    </div>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Tài sản"
        description="Khấu hao và phân bổ đường thẳng theo tháng, ghi sổ cái tự động. Sai thì huỷ lần ghi rồi chạy lại, không sửa số đã ghi."
        actions={canEdit && tab === 'list' ? <AssetDialog props={props} suppliers={await api<Supplier[]>('/accounting/suppliers').catch(() => [] as Supplier[])} defaultProperty={pid} /> : undefined}
      />
      <LinkTabs active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: `/assets?${new URLSearchParams({ tab: k, ...(pid ? { property: pid } : {}) })}` }))} />
      {tab === 'list' && <ListTab props={props} pid={pid} status={sp.status} chips={PropertyChips} href={href} pname={pname} canEdit={canEdit} today={today} />}
      {tab === 'depreciation' && <DepTab pid={pid} period={period} chips={PropertyChips} nav={PeriodNav} pname={pname} canEdit={canEdit} today={today} />}
      {tab === 'templates' && <TemplatesTab props={props} pname={pname} canEdit={canEdit} chain={chain} today={today} />}
      {tab === 'allocation' && <AllocationTab props={props} period={period} nav={PeriodNav} pname={pname} chain={chain} />}
    </div>
  );
}

async function ListTab({ pid, status, chips, href, pname, canEdit, today, props }: { props: Property[]; pid: string; status?: string; chips: React.ReactNode; href: (p: Partial<SP>) => string; pname: (id: string | null) => string; canEdit: boolean; today: string }) {
  const q = new URLSearchParams(Object.entries({ propertyId: pid, status }).filter(([, v]) => v) as [string, string][]);
  const rows = await api<AssetRow[]>(`/assets?${q}`).catch(() => [] as AssetRow[]);
  const live = rows.filter((r) => r.status !== 'DISPOSED');
  const sum = (k: 'cost' | 'accumulated' | 'bookValue') => live.reduce((s, r) => s + BigInt(r[k]), 0n);
  return (
    <div className="space-y-4">
      {chips}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Đang theo dõi" value={live.length} />
        <Stat label="Nguyên giá" value={<Money value={sum('cost')} />} />
        <Stat label="Đã khấu hao, phân bổ" value={<Money value={sum('accumulated')} />} />
        <Stat label="Giá trị còn lại" value={<Money value={sum('bookValue')} />} />
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        {[['', 'Tất cả'], ['ACTIVE', STATUS_VI.ACTIVE], ['FULLY_DEPRECIATED', STATUS_VI.FULLY_DEPRECIATED], ['DISPOSED', STATUS_VI.DISPOSED]].map(([k, l]) => (
          <Link key={k} href={href({ status: k })} className={cn('rounded-full border px-3 py-1', (status ?? '') === k && 'border-primary bg-primary text-primary-foreground')}>{l}</Link>
        ))}
      </div>
      {rows.length === 0 ? (
        <EmptyState title="Chưa có tài sản" description="Ghi tăng TSCĐ, công cụ dụng cụ hoặc chi phí trả trước để hệ thống tự khấu hao, phân bổ hằng tháng." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow><TableHead>Mã</TableHead><TableHead>Tên</TableHead><TableHead>Loại</TableHead><TableHead>Cơ sở</TableHead><TableHead className="text-right">Nguyên giá</TableHead><TableHead className="text-right">Đã KH/PB</TableHead><TableHead className="text-right">Còn lại</TableHead><TableHead>Tiến độ</TableHead><TableHead>Trạng thái</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.code}</TableCell>
                <TableCell>{r.name}<div className="text-xs text-muted-foreground">TK {r.assetAccount}{r.accumAccount ? `/${r.accumAccount}` : ''} → {r.expenseAccount}{r.usaliDept ? ` · ${r.usaliDept}` : ''}</div></TableCell>
                <TableCell>{KIND_VI[r.kind]}</TableCell>
                <TableCell>{pname(r.propertyId)}</TableCell>
                <TableCell className="text-right"><Money value={r.cost} /></TableCell>
                <TableCell className="text-right"><Money value={r.accumulated} /></TableCell>
                <TableCell className="text-right"><Money value={r.bookValue} /></TableCell>
                <TableCell className="whitespace-nowrap text-sm tabular-nums">{r.monthsPosted}/{r.months} tháng<div className="text-xs text-muted-foreground">từ {r.startMonth.slice(5)}/{r.startMonth.slice(0, 4)}</div></TableCell>
                <TableCell><Badge variant={r.status === 'ACTIVE' ? 'default' : r.status === 'DISPOSED' ? 'outline' : 'secondary'}>{STATUS_VI[r.status]}</Badge>{r.disposedOn && <div className="text-xs text-muted-foreground">{dmy(r.disposedOn)}</div>}</TableCell>
                <TableCell className="space-x-1 whitespace-nowrap text-right">{canEdit && r.status !== 'DISPOSED' && <><EditAssetDialog asset={r} /><TransferDialog asset={r} props={props} today={today} /><DisposeDialog asset={r} today={today} /></>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

async function DepTab({ pid, period, chips, nav, pname, canEdit, today }: { pid: string; period: string; chips: React.ReactNode; nav: React.ReactNode; pname: (id: string | null) => string; canEdit: boolean; today: string }) {
  const pq = pid ? `&propertyId=${pid}` : '';
  const [pv, runs] = await Promise.all([
    api<DepreciationPreview>(`/assets/depreciation/preview?period=${period}${pq}`).catch(() => null),
    api<DepreciationRun[]>(`/assets/depreciation/runs?${pq.slice(1)}`).catch(() => [] as DepreciationRun[]),
  ]);
  const todo = pv?.lines.filter((l) => l.amount !== '0') ?? [];
  const issues = pv?.lines.filter((l) => l.amount === '0' && l.skip && /chưa ghi kỳ|kỳ sau/.test(l.skip)) ?? [];
  const done = pv?.lines.filter((l) => l.skip === 'đã ghi kỳ này') ?? [];
  return (
    <div className="space-y-4">
      {chips}
      <div className="flex flex-wrap items-center justify-between gap-3">{nav}{canEdit && pv && <RunDepreciationButton period={period} propertyId={pid || undefined} total={pv.total} />}</div>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Cần ghi kỳ này" value={<Money value={pv?.total ?? '0'} />} sub={`${todo.length} tài sản, ghi ngày ${pv ? dmy(pv.postingDate) : ''}`} />
        <Stat label="Đã ghi kỳ này" value={done.length} sub="tài sản" />
        <Stat label="Cần xử lý" value={issues.length} sub="thiếu kỳ trước hoặc đã ghi kỳ sau" />
      </div>
      {issues.length > 0 && (
        <div className="rounded-md border border-destructive/40 p-3 text-sm">
          {issues.map((l) => <p key={l.assetId}>{l.code} {l.name}: {l.skip}</p>)}
        </div>
      )}
      {todo.length > 0 && (
        <Table>
          <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Tên</TableHead><TableHead>Cơ sở</TableHead><TableHead className="text-right">Số tiền tháng</TableHead></TableRow></TableHeader>
          <TableBody>{todo.map((l) => <TableRow key={l.assetId}><TableCell>{l.code}</TableCell><TableCell>{l.name}</TableCell><TableCell>{pname(l.propertyId)}</TableCell><TableCell className="text-right"><Money value={l.amount} /></TableCell></TableRow>)}</TableBody>
        </Table>
      )}
      <section className="space-y-2">
        <h2 className="font-semibold">Các lần đã ghi</h2>
        {runs.length === 0 ? <p className={ui.empty}>Chưa chạy khấu hao lần nào.</p> : (
          <Table>
            <TableHeader><TableRow><TableHead>Chứng từ</TableHead><TableHead>Kỳ</TableHead><TableHead>Ngày</TableHead><TableHead>Cơ sở</TableHead><TableHead className="text-right">Tổng</TableHead><TableHead>Người ghi</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {runs.map((r) => (
                <TableRow key={r.id} className={cn(r.reversedBy && 'text-muted-foreground line-through')}>
                  <TableCell>{r.voucherNo}</TableCell>
                  <TableCell>{r.period}</TableCell>
                  <TableCell>{dmy(r.postingDate)}</TableCell>
                  <TableCell>{pname(r.propertyId)}</TableCell>
                  <TableCell className="text-right"><Money value={r.total} /></TableCell>
                  <TableCell>{r.createdBy}</TableCell>
                  <TableCell className="text-right">{r.reversedBy ? <span className="text-xs no-underline">Đã huỷ ({r.reversedBy})</span> : canEdit && <ReverseRunButton id={r.id} voucherNo={r.voucherNo} today={today} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}

async function TemplatesTab({ props, pname, canEdit, chain, today }: { props: Property[]; pname: (id: string | null) => string; canEdit: boolean; chain: boolean; today: string }) {
  const [tpls, hist] = await Promise.all([api<JournalTemplateRow[]>('/journal-templates').catch(() => [] as JournalTemplateRow[]), chain ? api<JournalHistoryRow[]>('/journal-history').catch(() => [] as JournalHistoryRow[]) : Promise.resolve([] as JournalHistoryRow[])]);
  const thisMonth = new Map(hist.filter((h) => h.source === 'TEMPLATE' && !h.reversedBy && h.postingDate.slice(0, 7) === today.slice(0, 7)).map((h) => [h.refId, h.voucherNo]));
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">Các bút toán lặp lại hằng tháng: thuê nhà, lãi vay, phí quản lý… Mỗi mẫu ghi một lần mỗi tháng.</p>{canEdit && <TemplateDialog props={props} />}</div>
      {tpls.length === 0 ? <EmptyState title="Chưa có bút toán mẫu" description="Tạo mẫu một lần, mỗi tháng bấm Ghi sổ là xong." /> : (
        <Table>
          <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Tên</TableHead><TableHead>Cơ sở</TableHead><TableHead>Định khoản</TableHead><TableHead>Tháng {today.slice(5, 7)}</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {tpls.map((t) => (
              <TableRow key={t.id} className={cn(!t.isActive && 'text-muted-foreground')}>
                <TableCell className="font-medium">{t.code}<div className="text-xs text-muted-foreground">{t.voucherType}</div></TableCell>
                <TableCell>{t.name}</TableCell>
                <TableCell>{pname(t.propertyId)}</TableCell>
                <TableCell className="text-sm">{t.lines.map((l, i) => <div key={i} className="tabular-nums">{l.side === 'D' ? 'Nợ' : 'Có'} {l.account} {l.amount === '0' ? '(nhập khi ghi)' : <Money value={l.amount} />}</div>)}</TableCell>
                <TableCell>{thisMonth.get(t.id) ? <Badge variant="secondary">Đã ghi {thisMonth.get(t.id)}</Badge> : <span className="text-sm text-muted-foreground">Chưa ghi</span>}</TableCell>
                <TableCell className="space-x-1 whitespace-nowrap text-right">{canEdit && <><TemplateDialog props={props} tpl={t} /><PostTemplateDialog tpl={t} today={today} /></>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {hist.length > 0 && <History rows={hist} pname={pname} />}
    </div>
  );
}

async function AllocationTab({ props, period, nav, pname, chain }: { props: Property[]; period: string; nav: React.ReactNode; pname: (id: string | null) => string; chain: boolean }) {
  const rules = await api<AllocationRuleRow[]>('/allocation-rules').catch(() => [] as AllocationRuleRow[]);
  const previews = await Promise.all(rules.map((r) => api<AllocationPreview>(`/allocation-rules/${r.id}/preview?period=${period}`).catch(() => null)));
  const hist = chain ? await api<JournalHistoryRow[]>('/journal-history').catch(() => [] as JournalHistoryRow[]) : [];
  const done = new Map(hist.filter((h) => h.source === 'ALLOC' && !h.reversedBy && h.postingDate.slice(0, 7) === period).map((h) => [h.refId, h.voucherNo]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">{nav}{chain && <RuleDialog props={props} />}</div>
      <p className="text-sm text-muted-foreground">Chi phí văn phòng công ty ghi không gắn cơ sở, cuối tháng chia về từng cơ sở để báo cáo lãi lỗ theo cơ sở đầy đủ. Ghi vào ngày cuối tháng, chỉ kế toán / quản lý toàn chuỗi được ghi.</p>
      {rules.length === 0 ? <EmptyState title="Chưa có quy tắc phân bổ" description="Ví dụ: TK 6427 chia theo số phòng cho 4 khách sạn." /> : rules.map((r, i) => {
        const pv = previews[i];
        return (
          <section key={r.id} className={cn('space-y-2 rounded-lg border p-4', !r.isActive && 'opacity-60')}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h2 className="font-semibold">{r.code} · {r.name}</h2><p className="text-sm text-muted-foreground">TK {r.account} · {BASIS_VI[r.basis]}{r.basis === 'FIXED' && r.shares ? `: ${r.shares.map((s) => `${pname(s.propertyId)} ${s.percent}%`).join(', ')}` : ''}</p></div>
              <div className="flex items-start gap-2">{chain && <RuleDialog props={props} rule={r} />}{chain && (done.get(r.id) ? <Badge variant="secondary">Đã ghi {done.get(r.id)}</Badge> : <RunRuleButton id={r.id} period={period} disabled={!r.isActive || !pv || pv.amount === '0' || BigInt(pv.amount) < 0n} />)}</div>
            </div>
            {pv && (
              <Table>
                <TableHeader><TableRow><TableHead>Cơ sở</TableHead><TableHead className="text-right">Trọng số</TableHead><TableHead className="text-right">Phân bổ</TableHead></TableRow></TableHeader>
                <TableBody>
                  {pv.shares.map((s) => <TableRow key={s.propertyId}><TableCell>{pname(s.propertyId)}</TableCell><TableCell className="text-right tabular-nums">{r.basis === 'FIXED' ? `${Number(s.weight) / 100}%` : r.basis === 'ROOMS' ? `${s.weight} phòng` : <Money value={s.weight} />}</TableCell><TableCell className="text-right"><Money value={s.amount} /></TableCell></TableRow>)}
                  <TableRow><TableCell className="font-medium">Tổng chi phí chung tháng {period.slice(5)}</TableCell><TableCell /><TableCell className="text-right font-medium"><Money value={pv.amount} /></TableCell></TableRow>
                </TableBody>
              </Table>
            )}
          </section>
        );
      })}
    </div>
  );
}

function History({ rows, pname }: { rows: JournalHistoryRow[]; pname: (id: string | null) => string }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Đã ghi gần đây</h2>
      <Table>
        <TableHeader><TableRow><TableHead>Chứng từ</TableHead><TableHead>Ngày</TableHead><TableHead>Diễn giải</TableHead><TableHead>Cơ sở</TableHead><TableHead className="text-right">Số tiền</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.filter((h) => h.source === 'TEMPLATE').slice(0, 30).map((h) => (
            <TableRow key={h.id} className={cn(h.reversedBy && 'text-muted-foreground line-through')}>
              <TableCell>{h.voucherNo}</TableCell><TableCell>{dmy(h.postingDate)}</TableCell><TableCell>{h.description}</TableCell><TableCell>{pname(h.propertyId)}</TableCell><TableCell className="text-right"><Money value={h.total} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
