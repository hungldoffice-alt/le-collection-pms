import { FilterForm } from '@/components/pms/filter-form';
import { codeLabel, fmtDate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { vnd, type AllotmentBoard, type AllotmentPerformance, type BookingCatalog, type CommissionRow, type Me, type Production, type Property, type SalesAgent, type SalesContract } from '@/lib/api';
import { RankBars } from '@/components/pms/charts';
import { Money, Stat } from '@/components/pms/layout';
import { propertyStyle } from '@/components/pms/property';
import { vndShort } from '@/lib/format';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { SourceForm, SourceToggle, SegmentForm } from './catalog-client';
import { AgentForm, AgentToggle, AllotmentForm, BookingForm, CommissionTable, ContractForm, ContractToggle, ReleaseButton, SeasonsForm } from './sales-client';
import { ui } from '@/lib/ui';
import { ALLOTMENT_KIND, kindTerms, periodText } from './allotment-labels';
import { Badge } from '@/components/ui/badge';

const dmy = (s: string | null | undefined) => fmtDate(s);
const addDays = (s: string, n: number) => new Date(new Date(s.slice(0, 10) + 'T00:00:00Z').getTime() + n * 86400_000).toISOString().slice(0, 10);
const TABS = [['production', 'Sản lượng'], ['board', 'Phòng giữ cho đối tác'], ['contracts', 'Hợp đồng'], ['agents', 'Đối tác'], ['commissions', 'Hoa hồng'], ['sources', 'Nguồn, phân khúc']] as const;
const KIND: Record<string, string> = { TA: 'Đại lý (TA)', TO: 'Lữ hành (TO)', OTA: 'OTA', CORPORATE: 'Doanh nghiệp' };

/** LC-SALES B2B: đối tác, hợp đồng giá, allotment, đặt phòng theo hợp đồng và hoa hồng. */
export default async function SalesPage(
  props0: { searchParams: Promise<{ property?: string; tab?: string; from?: string; to?: string; by?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'SALES', 'FRONT_OFFICE', 'ACCOUNTANT'].includes(r.role))));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <p>Phần này dành cho kinh doanh, lễ tân, kế toán và quản lý.</p>;
  const has = (...roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === prop.id)));
  const canSell = has('SALES', 'MANAGER');
  const canBook = has('SALES', 'MANAGER', 'FRONT_OFFICE');
  const canPay = has('ACCOUNTANT', 'MANAGER');
  const tab = TABS.some(([k]) => k === searchParams.tab) ? searchParams.tab : 'production';
  const href = (t: string, pid = prop.id) => `/sales?property=${pid}&tab=${t}`;

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Đại lý, hợp đồng</h1>
      <PropertyChips items={allowed} active={prop.id} href={(id) => href(tab as string, id)} />
      <div className="flex gap-2 overflow-x-auto overflow-y-hidden border-b border-border">
        {TABS.map(([k, label]) => (
          <Link key={k} href={href(k)} aria-current={tab === k ? 'page' : undefined} className={cn('-mb-px inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium', tab === k ? 'border-brand' : 'border-transparent text-muted-foreground')}>{label}</Link>
        ))}
      </div>
      {tab === 'production' && <ProductionTab pid={prop.id} bd={prop.businessDate.slice(0, 10)} sp={searchParams} />}
      {tab === 'sources' && <Sources pid={prop.id} canSell={canSell} />}
      {tab === 'board' && <Board pid={prop.id} from={searchParams.from ?? prop.businessDate.slice(0, 10)} />}
      {tab === 'contracts' && <Contracts pid={prop.id} canSell={canSell} canBook={canBook} />}
      {tab === 'agents' && <Agents canSell={canSell} />}
      {tab === 'commissions' && <Commissions pid={prop.id} canPay={canPay} />}
    </div>
  );
}

async function Board({ pid, from }: { pid: string; from: string }) {
  const to = addDays(from, 14);
  const [b, perf] = await Promise.all([api<AllotmentBoard>(`/properties/${pid}/allotment-board?from=${from}&to=${to}`), api<AllotmentPerformance>(`/properties/${pid}/allotment-performance?from=${from}&to=${addDays(from, 30)}`)]);
  return (
    <div className="space-y-3">
      <PerformanceBlock perf={perf} />
      <h2 className="pt-2 font-medium">Lịch phòng còn bán và phòng đang giữ</h2>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Mỗi ô: phòng còn bán công khai / phòng đang giữ cho đối tác (đã bán trong phần giữ). Phần giữ chưa bán tự nhả khi qua hạn nhả phòng của hợp đồng.</p>
        <div className="flex gap-2 text-sm">
          <Link className="rounded-md border border-border px-3 py-1.5" href={`/sales?property=${pid}&tab=board&from=${addDays(from, -14)}`}>← 14 ngày</Link>
          <Link className="rounded-md border border-border px-3 py-1.5" href={`/sales?property=${pid}&tab=board&from=${to}`}>14 ngày →</Link>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr><th className="px-3 py-2 text-left">Hạng phòng</th>{b.nights.map((n) => <th key={n} className="px-1 py-2 font-normal">{dmy(n).slice(0, 5)}</th>)}</tr>
          </thead>
          <tbody>
            {b.types.map((t) => (
              <tr key={t.roomTypeId} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{t.name}</td>
                {t.nights.map((n) => (
                  <td key={n.night} className={cn('px-1 py-2 text-center tabular-nums', n.publicSellable === 0 && 'bg-destructive/5')}>
                    <div className="font-semibold">{n.publicSellable}</div>
                    {n.allotted > 0 && <div className="text-xs text-warning">{n.held} giữ ({n.picked}/{n.allotted})</div>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Tình hình quỹ phòng 30 đêm tới theo hợp đồng và các kỳ mua đứt / cam kết đã hết mà chưa chốt */
function PerformanceBlock({ perf }: { perf: AllotmentPerformance }) {
  return (
    <>
      {perf.due.length > 0 && (
        <div role="status" className="space-y-1 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <p className="font-medium">Có {perf.due.length} kỳ quỹ phòng đã hết, chờ kế toán chốt</p>
          <ul className="space-y-1">
            {perf.due.map((d) => (
              <li key={d.contractId + d.period}><Link href={`/sales/contracts/${d.contractId}/allotment`} className="text-primary underline underline-offset-4">{d.agent}, {d.code}, {periodText(d.period)}</Link>: {d.shortfall} phòng-đêm phải trả, <b><Money value={d.amount} /> ₫</b></li>
            ))}
          </ul>
        </div>
      )}
      <h2 className="font-medium">Quỹ phòng 30 đêm tới theo hợp đồng</h2>
      {perf.rows.length === 0 ? (
        <p className={ui.empty}>Chưa giữ phòng cho đối tác nào trong 30 đêm này. Đặt quỹ phòng ở tab Hợp đồng.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="max-lg:min-w-[11rem]">Đối tác</th><th>Loại</th><th className="min-w-40">Đã dùng / quỹ (phòng-đêm)</th><th className="text-right">Còn giữ</th><th>Sắp nhả trong 7 ngày</th><th className="text-right">Phải trả dự kiến</th></tr></thead>
            <tbody>
              {perf.rows.map((r) => (
                <tr key={r.contractId} className="border-t border-border">
                  <td><Link href={`/sales/contracts/${r.contractId}/allotment`} className="font-medium text-primary underline-offset-4 hover:underline">{r.agent}</Link><div className="font-mono text-xs text-muted-foreground">{r.code}{!r.isActive && ' (đã ngừng)'}</div></td>
                  <td className="whitespace-nowrap">{ALLOTMENT_KIND[r.kind]}{r.kind === 'COMMIT' && <div className="text-xs text-muted-foreground">bảo đảm {(r.commitBp ?? 0) / 100}%</div>}</td>
                  <td>
                    <span className="tabular-nums">{r.picked} / {r.contracted} ({Math.round(r.usedBp / 100)}%)</span>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><span className={cn('block h-full rounded-full', r.shortfall > 0 ? 'bg-warning' : 'bg-success')} style={{ width: `${Math.min(100, r.usedBp / 100)}%` }} /></span>
                  </td>
                  <td className="text-right tabular-nums">{r.outstanding}</td>
                  <td>{r.releasing > 0 ? `${r.releasing} phòng-đêm, từ ${dmy(r.nextRelease)}` : '–'}</td>
                  <td className="text-right">{r.kind === 'SOFT' ? '–' : <><Money value={r.amount} /> ₫<div className="text-xs text-muted-foreground">{r.shortfall} phòng-đêm</div></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Phải trả dự kiến: số đối tác trả nếu từ giờ không bán thêm phòng nào trong 30 đêm này (mua đứt: mọi phòng không dùng; cam kết: phần dưới mức bảo đảm).</p>
    </>
  );
}

async function Contracts({ pid, canSell, canBook }: { pid: string; canSell: boolean; canBook: boolean }) {
  const [contracts, agents, prop] = await Promise.all([api<SalesContract[]>(`/properties/${pid}/contracts`), api<SalesAgent[]>('/sales/agents'), api<{ businessDate: string; roomTypes: { id: string; code: string; name: string; baseRate: string }[] }>(`/properties/${pid}`)]);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        {contracts.map((c) => (
          <div key={c.id} className={cn('space-y-2 rounded-lg border border-border p-3 text-sm', !c.isActive && 'border-dashed bg-muted/40 text-muted-foreground')}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="font-medium">{c.agent.name}</span>
                <span className="ml-2 font-mono text-xs text-muted-foreground">{c.code}</span>
                {c.allotmentKind !== 'SOFT' && <Badge variant="warning" className="ml-2">{ALLOTMENT_KIND[c.allotmentKind]}</Badge>}
                <div className="text-xs text-muted-foreground">
                  {c.rateType === 'NET' ? 'Giá net' : `Hoa hồng ${c.commissionBp / 100}%`} · hiệu lực {dmy(c.validFrom)} → {dmy(c.validTo)} · {kindTerms(c)} · {c._count.reservations} đặt phòng
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link href={`/sales/contracts/${c.id}/allotment`} className={ui.link}>Quỹ phòng</Link>
                <Link href={`/sales/contracts/${c.id}`} className={ui.link}>FOC, thưởng sản lượng</Link>
                {!c.isActive && c.econtractRequiredAt ? <Link href={`/sales/econtracts?property=${pid}`} className="rounded bg-warning/10 px-1.5 py-0.5 text-xs text-warning">Chờ hợp đồng điện tử ký đủ</Link> : canSell && <ContractToggle id={c.id} code={c.code} agent={c.agent.name} kind={c.allotmentKind} active={c.isActive} />}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {c.rates.map((r) => <span key={r.roomTypeId} className="rounded bg-muted px-2 py-1">{r.roomType.name}: <b>{vnd(r.rate)}</b> <span className="text-muted-foreground">(giá công bố {vnd(r.roomType.baseRate)})</span></span>)}
            </div>
            {c.isActive && (
              <div className="flex flex-wrap gap-2">
                {canSell && <AllotmentForm contract={c} defaultFrom={prop.businessDate.slice(0, 10)} />}
                {canSell && <SeasonsForm contract={c} />}
                {canBook && <BookingForm contract={c} defaultFrom={prop.businessDate.slice(0, 10)} />}
              </div>
            )}
          </div>
        ))}
        {contracts.length === 0 && <p className={ui.empty}>Chưa có hợp đồng nào tại cơ sở này.</p>}
      </div>
      {canSell && <ContractForm propertyId={pid} agents={agents.filter((a) => a.isActive)} roomTypes={prop.roomTypes} />}
      {canSell && <ReleaseButton propertyId={pid} />}
    </div>
  );
}

async function Agents({ canSell }: { canSell: boolean }) {
  // Rà giao diện 13/12: thanh dư nợ tín dụng tổng so hạn mức (Phase 146) ngay trên danh sách đối tác; vai trò không xem được công nợ thì bỏ cột
  const [agents, exposure] = await Promise.all([
    api<SalesAgent[]>('/sales/agents'),
    api<{ items: { id: string; limit: string | null; total: string; usedBp: number | null; status: 'OVER' | 'WARN' | 'OK' | 'NO_LIMIT' }[] }>('/ar/credit-exposure').catch(() => null),
  ]);
  const exp = new Map((exposure?.items ?? []).map((x) => [x.id, x]));
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
        <thead className="text-left text-xs text-muted-foreground"><tr className="border-b border-border"><th className="py-2">Mã</th><th className="min-w-[12rem]">Tên</th><th>Loại</th><th>MST</th><th>Liên hệ</th><th>Hạn thanh toán</th>{exposure && <th className="min-w-36">Dư nợ / hạn mức</th>}<th>HĐ / đặt phòng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>
          {agents.map((a) => (
            <tr key={a.id} className={cn('border-b border-border', !a.isActive && 'bg-muted/40 text-muted-foreground')}>
              <td className="py-2 font-mono text-xs">{a.code}</td>
              <td>{a.name}</td>
              <td>{KIND[a.kind]}</td>
              <td>{a.taxCode ?? '—'}</td>
              <td className="text-xs">{[a.contactName, a.phone, a.email].filter(Boolean).join(' · ') || '—'}</td>
              <td>{a.paymentTermDays} ngày</td>
              {exposure && <td><ExposureBar e={exp.get(a.id)} /></td>}
              <td>{a._count.contracts} / {a._count.reservations}</td>
              <td>{canSell && <AgentToggle id={a.id} active={a.isActive} />}</td>
            </tr>
          ))}
          {agents.length === 0 && <tr><td colSpan={exposure ? 9 : 8} className="py-4 text-muted-foreground">Chưa có đối tác.</td></tr>}
        </tbody>
      </table></div>
      {canSell && <AgentForm />}
    </div>
  );
}

/** Thanh dư nợ so hạn mức: xanh dưới ngưỡng cảnh báo, vàng gần hạn mức, đỏ vượt */
function ExposureBar({ e }: { e?: { limit: string | null; total: string; usedBp: number | null; status: 'OVER' | 'WARN' | 'OK' | 'NO_LIMIT' } }) {
  if (!e) return <span className="text-xs text-muted-foreground">—</span>;
  if (e.limit === null || e.usedBp === null) return <span className="text-xs text-muted-foreground">Chưa đặt hạn mức{e.total !== '0' ? `, dư nợ ${vndShort(BigInt(e.total))}` : ''}</span>;
  const pct = Math.round(e.usedBp / 100);
  return (
    <Link href={`/ar?tab=exposure`} className="block space-y-1" title="Xem chi tiết dư nợ tín dụng">
      <span className="block h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} aria-label="Dư nợ so hạn mức">
        <span className={cn('block h-full rounded-full', e.status === 'OVER' ? 'bg-destructive' : e.status === 'WARN' ? 'bg-warning' : 'bg-success')} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span className={cn('block text-xs tabular-nums', e.status === 'OVER' ? 'font-medium text-destructive' : 'text-muted-foreground')}>{pct}% · {vndShort(BigInt(e.total))} / {vndShort(BigInt(e.limit))}</span>
    </Link>
  );
}

async function Commissions({ pid, canPay }: { pid: string; canPay: boolean }) {
  const rows = await api<CommissionRow[]>(`/properties/${pid}/commissions`);
  return <CommissionTable propertyId={pid} rows={rows} canPay={canPay} />;
}

const BY = [['source', 'Nguồn đặt'], ['segment', 'Phân khúc'], ['agent', 'Đối tác'], ['roomType', 'Hạng phòng']] as const;
const SRC_KIND: Record<string, string> = { DIRECT: 'Trực tiếp', WALK_IN: 'Vãng lai', OTA: 'OTA', AGENT: 'Đại lý', OTHER: 'Khác' };

/** Sản lượng theo đêm lưu trú: đêm phòng, doanh thu, ADR, tỷ trọng và pick-up 7 ngày; mặc định tháng của ngày kinh doanh. */
async function ProductionTab({ pid, bd, sp }: { pid: string; bd: string; sp: { from?: string; to?: string; by?: string } }) {
  const monthStart = bd.slice(0, 8) + '01';
  const nextMonth = new Date(Date.UTC(+bd.slice(0, 4), +bd.slice(5, 7), 1)).toISOString().slice(0, 10);
  const ok = (d?: string) => d && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const from = ok(sp.from) ? sp.from! : monthStart;
  const to = ok(sp.to) && sp.to! > from ? sp.to! : from === monthStart ? nextMonth : addDays(from, 30);
  const by = BY.some(([k]) => k === sp.by) ? sp.by! : 'source';
  // Nguồn đặt, phân khúc lưu bằng mã (DIRECT, GROUP…): hiện tên tiếng Việt; tên đối tác, hạng phòng giữ nguyên
  const keyLabel = (k: string) => (by === 'source' || by === 'segment' ? codeLabel(k) : k);
  const p = await api<Production>(`/properties/${pid}/production?from=${from}&to=${to}&by=${by}`).catch((e: Error) => e);
  const link = (o: Record<string, string>) => `/sales?${new URLSearchParams({ property: pid, tab: 'production', from, to, by, ...o })}`;
  const prevFrom = new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 2, 1)).toISOString().slice(0, 10);
  const nextFrom = new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7), 1)).toISOString().slice(0, 10);
  const monthEnd = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 1)).toISOString().slice(0, 10);
  if (p instanceof Error) return <p className="text-sm text-destructive">{p.message}</p>;
  const ps = propertyStyle(pid);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="property" value={pid} />
          <input type="hidden" name="tab" value="production" />
          <input type="hidden" name="by" value={by} />
          <label className="sr-only" htmlFor="pr-from">Từ ngày</label>
          <DateInput id="pr-from" name="from" defaultValue={from} className="h-11 rounded-md border border-input bg-card px-2" />
          <span className="text-muted-foreground">đến trước</span>
          <label className="sr-only" htmlFor="pr-to">Đến ngày</label>
          <DateInput id="pr-to" name="to" defaultValue={to} className="h-11 rounded-md border border-input bg-card px-2" />
        </FilterForm>
        <div className="flex gap-2 text-sm">
          <Link className="rounded-md border px-3 py-1.5" href={link({ from: prevFrom, to: monthEnd(prevFrom) })}>← Tháng trước</Link>
          <Link className="rounded-md border px-3 py-1.5" href={link({ from: nextFrom, to: monthEnd(nextFrom) })}>Tháng sau →</Link>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Đêm phòng" value={p.total.roomNights.toLocaleString('vi-VN')} sub={`${p.days} ngày`} />
        <Stat label="Doanh thu phòng" value={vndShort(p.total.revenue)} sub="giá gộp" />
        <Stat label="ADR" value={vndShort(p.total.adr)} sub="giá trung bình mỗi đêm" />
        <Stat label="Đặt phòng" value={p.total.bookings} sub={`đặt mới từ ${dmy(p.pickupSince)}`} />
      </div>
      <nav aria-label="Nhóm theo" className="flex flex-wrap gap-2 text-sm">
        {BY.map(([k, l]) => <Link key={k} href={link({ by: k })} aria-current={by === k ? 'page' : undefined} className={cn('inline-flex h-11 items-center rounded-full border px-3', by === k ? 'border-foreground font-medium' : 'bg-card hover:bg-muted')}>{l}</Link>)}
      </nav>
      {p.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Chưa có đêm phòng nào trong khoảng này.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="rounded-xl border bg-card p-4">
            <h3 className="mb-3 text-sm font-medium">Doanh thu phòng theo {BY.find(([k]) => k === by)![1].toLowerCase()}</h3>
            <RankBars fill={ps.dot} rows={p.rows.slice(0, 10).map((r) => ({ key: r.key, label: keyLabel(r.key), value: Number(r.revenue), display: vndShort(r.revenue), sub: `${r.share}%` }))} />
          </div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr><th className="px-3 py-2 font-medium">{BY.find(([k]) => k === by)![1]}</th><th className="px-3 py-2 text-right font-medium">Đặt</th><th className="px-3 py-2 text-right font-medium">Đêm</th><th className="px-3 py-2 text-right font-medium">Doanh thu</th><th className="px-3 py-2 text-right font-medium">ADR</th><th className="px-3 py-2 text-right font-medium">Tỷ trọng</th><th className="px-3 py-2 text-right font-medium" title="Đêm phòng của đặt phòng tạo trong 7 ngày gần nhất">Pick-up</th></tr>
              </thead>
              <tbody>
                {p.rows.map((r) => (
                  <tr key={r.key} className="border-t">
                    <td className="max-w-48 truncate px-3 py-2">{keyLabel(r.key)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.bookings}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.roomNights}</td>
                    <td className="px-3 py-2 text-right"><Money value={r.revenue} /></td>
                    <td className="px-3 py-2 text-right"><Money value={r.adr} /></td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.share.toLocaleString('vi-VN')}%</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.pickupNights || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Tính theo đêm lưu trú trong khoảng, giá mỗi đêm đã gồm phí phục vụ 5% và VAT. Đặt phòng huỷ hoặc không đến đã nhả đêm nên không tính.</p>
    </div>
  );
}

async function Sources({ pid, canSell }: { pid: string; canSell: boolean }) {
  const cat = await api<BookingCatalog>(`/properties/${pid}/booking-catalog`);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Nguồn đặt</th><th className="px-3 py-2 font-medium">Loại</th><th className="px-3 py-2 font-medium">Phân khúc mặc định</th><th className="px-3 py-2"><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {cat.sources.map((s) => (
                <tr key={s.id} className={cn('border-t', !s.isActive && 'bg-muted/40 text-muted-foreground')}>
                  <td className="px-3 py-2">{codeLabel(s.name)}</td>
                  <td className="px-3 py-2">{SRC_KIND[s.kind]}</td>
                  <td className="px-3 py-2">{s.defaultSegment ? codeLabel(s.defaultSegment) : '–'}</td>
                  <td className="px-3 py-2 text-right">{canSell && <SourceToggle propertyId={pid} name={s.name} active={s.isActive} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {cat.segments.map((s) => <span key={s.id} className={cn('rounded-full border px-3 py-1', !s.isActive && 'border-dashed text-muted-foreground')}>{codeLabel(s.name)}{!s.isActive && ' (ngừng dùng)'}</span>)}
        </div>
      </div>
      {canSell && (
        <div className="space-y-4">
          <SourceForm propertyId={pid} segments={cat.segments.filter((s) => s.isActive).map((s) => s.name)} />
          <SegmentForm propertyId={pid} />
        </div>
      )}
    </div>
  );
}
