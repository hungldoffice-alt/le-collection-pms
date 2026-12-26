import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { AGING_LABEL, fmtDate, fmtDateTime, DUNNING_LABEL, type AgingBucket, type DunningStage } from '@lc/shared';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import type { Me } from '@/lib/api';
import { money } from '@/lib/format';
import { hasPermAt } from '@/lib/perm';
import { api } from '@/lib/server-api';
import { OverrideForm, RunDunning } from './dunning-client';
import { ui } from '@/lib/ui';

type Bk = Record<AgingBucket | 'total', string>;
type Aging = { asOf: string; buckets: AgingBucket[]; rows: ({ entity: string; propertyId: string; property: string; agentCode: string; agent: string } & Bk)[]; byEntity: ({ entity: string; taxCode: string } & Bk)[]; byProperty: ({ propertyId: string; property: string; entity: string } & Bk)[]; total: Bk };
type Holds = { asOf: string; holdDays: number; agents: { id: string; code: string; name: string; hasEmail: boolean; outstanding: string; overdue: string; maxLate: number; onHold: boolean; holdSince: string | null; override: { until: string; by: string; reason: string } | null; notices: { stage: DunningStage; status: string; sentTo: string | null; error: string | null; createdAt: string }[] }[] };
const ST: Record<string, string> = { SENT: 'đã gửi', SKIPPED: 'chưa gửi', FAILED: 'gửi lỗi' };

/** Phase 89: tuổi nợ theo pháp nhân / cơ sở, nhắc nợ theo mốc, khoá tín dụng */
export default async function DunningPage() {
  const me = await api<Me>('/auth/me');
  if (!me.roles.some((r) => ['ACCOUNTANT', 'MANAGER', 'SALES', 'ADMIN'].includes(r.role))) return <EmptyState title="Phần này dành cho kế toán công nợ, kinh doanh và quản lý" />;
  const [aging, holds] = await Promise.all([api<Aging>('/ar/aging'), api<Holds>('/ar/credit-holds')]);
  const admin = me.roles.some((r) => r.role === 'ADMIN' && r.propertyId === null);
  const canRun = hasPermAt(me, 'AR.DUNNING', null);
  const cols = aging.buckets;
  const Row = ({ label, sub, b }: { label: string; sub?: string; b: Bk }) => (
    <tr className="border-t">
      <td className="py-1.5 pr-3">{label}{sub && <span className="block text-xs text-muted-foreground">{sub}</span>}</td>
      {cols.map((k) => <td key={k} className={`py-1.5 pr-3 text-right tabular-nums ${k !== 'current' && Number(b[k]) > 0 ? (k === 'd0_30' ? 'text-warning' : 'text-destructive') : ''}`}>{Number(b[k]) ? money(b[k]) : ''}</td>)}
      <td className="py-1.5 text-right font-medium tabular-nums">{money(b.total)}</td>
    </tr>
  );
  const Head = ({ first }: { first: string }) => (
    <thead><tr className="text-left text-xs text-muted-foreground"><th className="max-lg:min-w-[11rem] pb-1 pr-3 font-normal">{first}</th>{cols.map((k) => <th key={k} className="pb-1 pr-3 text-right font-normal">{AGING_LABEL[k]}</th>)}<th className="pb-1 text-right font-normal">Tổng còn nợ</th></tr></thead>
  );
  return (
    <div className="max-w-6xl space-y-6">
      <Link href="/ar" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Công nợ phải thu</Link>
      <PageHeader title="Tuổi nợ, nhắc nợ" description={`Tính đến ${fmtDate(aging.asOf)}. Hệ thống tự gửi sao kê qua email nhận sao kê của đối tác 3 ngày trước hạn, khi quá hạn 1 ngày và 15 ngày (mỗi hoá đơn mỗi mốc một lần). Đối tác còn hoá đơn quá hạn trên ${holds.holdDays} ngày bị khoá tín dụng: không chuyển thêm công nợ, không nhận đặt phòng trả sau cho đến khi thu đủ phần quá hạn, hoặc quản trị hệ thống cho vượt có thời hạn.`} />
      {canRun && <RunDunning />}

      <section className="space-y-2">
        <h2 className="font-medium">Theo pháp nhân</h2>
        {aging.byEntity.length === 0 ? <EmptyState title="Không còn công nợ phải thu" /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm"><Head first="Pháp nhân" /><tbody>{aging.byEntity.map((e) => <Row key={e.taxCode || e.entity} label={e.entity} sub={e.taxCode ? `MST ${e.taxCode}` : undefined} b={e} />)}<Row label="Tổng cộng" b={aging.total} /></tbody></table></div>
        )}
      </section>
      {aging.byProperty.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Theo cơ sở</h2>
          <div className="overflow-x-auto"><table className="w-full text-sm"><Head first="Cơ sở" /><tbody>{aging.byProperty.map((p) => <Row key={p.propertyId} label={p.property} sub={p.entity} b={p} />)}</tbody></table></div>
        </section>
      )}
      {aging.rows.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Theo đối tác</h2>
          <div className="overflow-x-auto"><table className="w-full text-sm"><Head first="Đối tác · cơ sở" /><tbody>{aging.rows.map((r) => <Row key={`${r.propertyId}|${r.agentCode}`} label={`${r.agentCode} · ${r.agent}`} sub={r.property} b={r} />)}</tbody></table></div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">Khoá tín dụng và lịch sử nhắc nợ</h2>
        {holds.agents.length === 0 ? <p className={ui.empty}>Không có đối tác còn nợ.</p> : (
          <ul className="space-y-2">
            {holds.agents.map((a) => (
              <li key={a.id} className={`rounded-lg border bg-card p-3 text-sm ${a.onHold && !a.override ? 'border-destructive/60' : ''}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{a.code} · {a.name}</span>
                  <span className="text-xs text-muted-foreground">Còn nợ {money(a.outstanding)}, quá hạn {money(a.overdue)}{a.maxLate > 0 ? `, lâu nhất ${a.maxLate} ngày` : ''}</span>
                </div>
                <p className="mt-1 text-xs">
                  {a.onHold ? <span className="text-destructive">Đang khoá tín dụng{a.holdSince ? ` từ ${fmtDateTime(a.holdSince)}` : ''}</span> : <span className="text-muted-foreground">Không khoá</span>}
                  {a.override && <span className="text-warning"> · Được vượt đến {fmtDateTime(a.override.until)} ({a.override.by}: {a.override.reason})</span>}
                  {!a.hasEmail && <span className="text-warning"> · Chưa có email nhận sao kê</span>}
                </p>
                {a.notices.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Nhắc gần đây: {a.notices.map((n) => `${DUNNING_LABEL[n.stage]} ${fmtDateTime(n.createdAt)} ${ST[n.status] ?? n.status}${n.error ? ` (${n.error})` : ''}`).join('; ')}</p>}
                {admin && (a.onHold || a.override) && <div className="mt-2"><OverrideForm agentId={a.id} agent={a.name} active={!!a.override} /></div>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
