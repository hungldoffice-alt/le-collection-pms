import Link from 'next/link';
import { vnd, type AllotmentBoard, type CommissionRow, type Me, type Property, type SalesAgent, type SalesContract } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { AgentForm, AgentToggle, AllotmentForm, BookingForm, CommissionTable, ContractForm, ContractToggle, HardBlockStatement } from './sales-client';

const dmy = (s: string) => s.slice(0, 10).split('-').reverse().join('/');
const addDays = (s: string, n: number) => new Date(new Date(s.slice(0, 10) + 'T00:00:00Z').getTime() + n * 86400_000).toISOString().slice(0, 10);
const TABS = [['board', 'Allotment'], ['contracts', 'Hợp đồng'], ['agents', 'Đối tác'], ['commissions', 'Hoa hồng']] as const;
const KIND: Record<string, string> = { TA: 'Đại lý (TA)', TO: 'Lữ hành (TO)', OTA: 'OTA', CORPORATE: 'Doanh nghiệp' };

/** LC-SALES B2B: đối tác, hợp đồng giá, allotment, đặt phòng theo hợp đồng và hoa hồng. */
export default async function SalesPage({ searchParams }: { searchParams: { property?: string; tab?: string; from?: string } }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => p.kind !== 'SPA' && (global || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'SALES', 'FRONT_OFFICE', 'ACCOUNTANT'].includes(r.role))));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <p>Phần này dành cho kinh doanh, lễ tân, kế toán và quản lý.</p>;
  const has = (...roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === prop.id)));
  const canSell = has('SALES', 'MANAGER');
  const canBook = has('SALES', 'MANAGER', 'FRONT_OFFICE');
  const canPay = has('ACCOUNTANT', 'MANAGER');
  const tab = TABS.some(([k]) => k === searchParams.tab) ? searchParams.tab : 'board';
  const href = (t: string, pid = prop.id) => `/sales?property=${pid}&tab=${t}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {allowed.map((p) => (
          <Link key={p.id} href={href(tab as string, p.id)} className={cn('rounded-full border px-3 py-1 text-xs', p.id === prop.id ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{p.name}</Link>
        ))}
      </div>
      <div className="flex gap-2 border-b border-border">
        {TABS.map(([k, label]) => (
          <Link key={k} href={href(k)} className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium', tab === k ? 'border-brand' : 'border-transparent text-muted-foreground')}>{label}</Link>
        ))}
      </div>
      {tab === 'board' && <Board pid={prop.id} from={searchParams.from ?? prop.businessDate.slice(0, 10)} />}
      {tab === 'contracts' && <Contracts pid={prop.id} canSell={canSell} canBook={canBook} />}
      {tab === 'agents' && <Agents canSell={canSell} />}
      {tab === 'commissions' && <Commissions pid={prop.id} canPay={canPay} />}
    </div>
  );
}

async function Board({ pid, from }: { pid: string; from: string }) {
  const to = addDays(from, 14);
  const b = await api<AllotmentBoard>(`/properties/${pid}/allotment-board?from=${from}&to=${to}`);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Mỗi ô: phòng còn bán công khai / phòng đang giữ cho đối tác (đã bán trong allotment). Phần giữ chưa bán tự nhả khi qua hạn cut-off của hợp đồng.</p>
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
                  <td key={n.night} className={cn('px-1 py-2 text-center tabular-nums', n.publicSellable === 0 && 'bg-red-50')}>
                    <div className="font-semibold">{n.publicSellable}</div>
                    {n.allotted > 0 && <div className="text-[11px] text-amber-700">{n.held} giữ ({n.picked}/{n.allotted})</div>}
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

async function Contracts({ pid, canSell, canBook }: { pid: string; canSell: boolean; canBook: boolean }) {
  const [contracts, agents, prop] = await Promise.all([api<SalesContract[]>(`/properties/${pid}/contracts`), api<SalesAgent[]>('/sales/agents'), api<{ businessDate: string; roomTypes: { id: string; code: string; name: string; baseRate: string }[] }>(`/properties/${pid}`)]);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        {contracts.map((c) => (
          <div key={c.id} className={cn('space-y-2 rounded-lg border border-border p-3 text-sm', !c.isActive && 'opacity-60')}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="font-medium">{c.agent.name}</span>
                <span className="ml-2 font-mono text-xs text-muted-foreground">{c.code}</span>
                {c.allotmentKind === 'HARD' && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">Mua đứt</span>}
                <div className="text-xs text-muted-foreground">
                  {c.rateType === 'NET' ? 'Giá net' : `Hoa hồng ${c.commissionBp / 100}%`} · hiệu lực {dmy(c.validFrom)} → {dmy(c.validTo)} · {c.allotmentKind === 'HARD' ? 'không tự nhả, tính tiền phòng không dùng' : `nhả allotment trước ${c.cutoffDays} ngày`} · {c._count.reservations} đặt phòng
                </div>
              </div>
              {canSell && <ContractToggle id={c.id} active={c.isActive} />}
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {c.rates.map((r) => <span key={r.roomTypeId} className="rounded bg-muted px-2 py-1">{r.roomType.name}: <b>{vnd(r.rate)}</b> <span className="text-muted-foreground">(giá công bố {vnd(r.roomType.baseRate)})</span></span>)}
            </div>
            {c.isActive && (
              <div className="flex flex-wrap gap-2">
                {canSell && <AllotmentForm contract={c} defaultFrom={prop.businessDate.slice(0, 10)} />}
                {canBook && <BookingForm contract={c} defaultFrom={prop.businessDate.slice(0, 10)} />}
                {c.allotmentKind === 'HARD' && <HardBlockStatement contract={c} businessDate={prop.businessDate.slice(0, 10)} />}
              </div>
            )}
          </div>
        ))}
        {contracts.length === 0 && <p className="text-sm text-muted-foreground">Chưa có hợp đồng nào tại cơ sở này.</p>}
      </div>
      {canSell && <ContractForm propertyId={pid} agents={agents.filter((a) => a.isActive)} roomTypes={prop.roomTypes} />}
    </div>
  );
}

async function Agents({ canSell }: { canSell: boolean }) {
  const agents = await api<SalesAgent[]>('/sales/agents');
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr className="border-b border-border"><th className="py-2">Mã</th><th>Tên</th><th>Loại</th><th>MST</th><th>Liên hệ</th><th>Hạn thanh toán</th><th>HĐ / đặt phòng</th><th /></tr></thead>
        <tbody>
          {agents.map((a) => (
            <tr key={a.id} className={cn('border-b border-border', !a.isActive && 'opacity-50')}>
              <td className="py-2 font-mono text-xs">{a.code}</td>
              <td>{a.name}</td>
              <td>{KIND[a.kind]}</td>
              <td>{a.taxCode ?? '—'}</td>
              <td className="text-xs">{[a.contactName, a.phone, a.email].filter(Boolean).join(' · ') || '—'}</td>
              <td>{a.paymentTermDays} ngày</td>
              <td>{a._count.contracts} / {a._count.reservations}</td>
              <td>{canSell && <AgentToggle id={a.id} active={a.isActive} />}</td>
            </tr>
          ))}
          {agents.length === 0 && <tr><td colSpan={8} className="py-4 text-muted-foreground">Chưa có đối tác.</td></tr>}
        </tbody>
      </table>
      {canSell && <AgentForm />}
    </div>
  );
}

async function Commissions({ pid, canPay }: { pid: string; canPay: boolean }) {
  const rows = await api<CommissionRow[]>(`/properties/${pid}/commissions`);
  return <CommissionTable propertyId={pid} rows={rows} canPay={canPay} />;
}
