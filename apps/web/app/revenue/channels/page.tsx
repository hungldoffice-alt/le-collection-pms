import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { COMMISSION_TIER_LABEL, fmtDate, fmtDateTime, type CommissionTier } from '@lc/shared';
import Link from 'next/link';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { ApplyList, CommissionInput, RuleForm, RuleOff, ScanButton } from './channels-client';
import { ui } from '@/lib/ui';

type Channel = { id: string; name: string; kind: string; isActive: boolean; commissionBp: number | null; tier: CommissionTier };
type Rule = { id: string; occupancyPct: number; minCommissionBp: number; action: 'CLOSE' | 'MIN_STAY'; actionLabel: string; minStay: number | null; horizonDays: number; isActive: boolean; note: string | null; createdBy: string; openClosures: number };
type Closure = { id: string; channel: string; stayDate: string; action: 'CLOSE' | 'MIN_STAY'; actionLabel: string; minStay: number | null; commissionBp: number; thresholdPct: number; occupancyPct: number; appliedAt: string | null; appliedBy: string | null; liftedAt: string | null };
type Board = { from: string; to: string; businessDate: string; rooms: number; hysteresisPct: number; nights: { date: string; sold: number; occupancyPct: number; closures: Closure[] }[]; toApply: Closure[]; toLift: Closure[]; leaks: { id: string; code: string; channel: string; checkIn: string; checkOut: string; createdAt: string; createdBy: string | null; status: string }[] };

const pct = (bp: number) => `${String(bp / 100).replace('.', ',')}%`;
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const closureLabel = (c: Closure) => `${fmtDate(c.stayDate)} · ${c.channel} · ${c.action === 'CLOSE' ? 'đóng' : `từ ${c.minStay} đêm`} (công suất ${c.occupancyPct}%, hoa hồng ${pct(c.commissionBp)})`;

/** Phase 117: đóng / hạn chế kênh OTA hoa hồng cao khi công suất cao, để phòng cuối bán qua kênh rẻ hơn và web trực tiếp */
export default async function ChannelsPage(props0: { searchParams: Promise<{ property?: string; from?: string }> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'RM.CHANNEL', p.id) && p.kind !== 'SPA' && p.kind !== 'RESTAURANT');
  if (!mine.length) return <EmptyState title="Chỉ quản lý, kinh doanh xem đóng kênh theo công suất" />;
  const pid = mine.find((p) => p.id === sp.property)?.id ?? mine[0].id;
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : undefined;
  const [channels, rules, board] = await Promise.all([
    api<Channel[]>(`/properties/${pid}/channels`),
    api<Rule[]>(`/properties/${pid}/channel-throttle/rules`),
    api<Board>(`/properties/${pid}/channel-throttle${from ? `?from=${from}&to=${addDays(from, 30)}` : ''}`),
  ]);
  const paid = channels.filter((c) => c.kind === 'OTA' || c.kind === 'AGENT');
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Đóng kênh tự động"
        description={`Khi công suất một đêm đạt ngưỡng, kênh OTA / đại lý hoa hồng cao bị đóng hoặc chỉ nhận từ số đêm tối thiểu, để phòng cuối bán qua kênh rẻ hơn và web trực tiếp (web, đặt trực tiếp không bao giờ bị đóng). Công suất xuống dưới ngưỡng trừ ${board.hysteresisPct} điểm thì mở lại. Hệ thống không đẩy lên kênh: người phụ trách đóng / mở trên OneCMS rồi bấm xác nhận ở đây.`}
      />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" defaultValue={pid} aria-label="Cơ sở" className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <ScanButton pid={pid} />
        <a href={`/revenue/channel-mix?property=${pid}`} className="text-primary underline-offset-2 hover:underline">Tỉ trọng doanh thu theo kênh</a>
      </FilterForm>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Cần đóng trên kênh ({board.toApply.length})</h2>
          <ApplyList pid={pid} kind="CLOSE" rows={board.toApply.map((c) => ({ id: c.id, label: closureLabel(c) }))} />
        </section>
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Cần mở lại trên kênh ({board.toLift.length})</h2>
          <ApplyList pid={pid} kind="LIFT" rows={board.toLift.map((c) => ({ id: c.id, label: `${fmtDate(c.stayDate)} · ${c.channel} · công suất đã giảm` }))} />
        </section>
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Công suất và kênh đang đóng, {fmtDate(board.from)} → {fmtDate(addDays(board.to, -1))} ({board.rooms} phòng bán)</h2>
          <div className="flex gap-3 text-sm">
            <Link className={ui.link} href={`/revenue/channels?property=${pid}&from=${addDays(board.from, -30)}`}>‹ 30 ngày trước</Link>
            <Link className={ui.link} href={`/revenue/channels?property=${pid}&from=${addDays(board.from, 30)}`}>30 ngày sau ›</Link>
          </div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-left">Đêm</th><th className="px-2 py-1.5 text-right">Đã bán</th><th className="px-2 py-1.5 text-right">Công suất</th><th className="px-2 py-1.5 text-left">Kênh đang đóng / hạn chế</th></tr></thead>
            <tbody>
              {board.nights.filter((n) => n.closures.length || n.occupancyPct >= Math.min(...rules.filter((r) => r.isActive).map((r) => r.occupancyPct), 101) - 10).map((n) => (
                <tr key={n.date} className="border-t border-border">
                  <td className="px-2 py-1">{fmtDate(n.date)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{n.sold}/{board.rooms}</td>
                  <td className={cn('px-2 py-1 text-right tabular-nums', n.closures.length > 0 && 'font-medium text-warning')}>{n.occupancyPct}%</td>
                  <td className="px-2 py-1">{n.closures.length ? n.closures.map((c) => `${c.channel} ${c.action === 'CLOSE' ? 'đóng' : `≥ ${c.minStay} đêm`}${c.appliedAt ? '' : ' (chưa đóng trên kênh)'}`).join('; ') : <span className="text-muted-foreground">Mở tất cả</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Chỉ hiện đêm có kênh đang đóng hoặc công suất gần ngưỡng (trong khoảng 10 điểm).</p>
      </section>

      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Quy tắc</h2>
        {rules.length === 0 ? <p className={ui.empty}>Chưa có quy tắc: chưa kênh nào bị đóng tự động.</p> : (
          <ul className="divide-y text-sm">
            {rules.map((r) => {
              const summary = `Từ ${r.occupancyPct}% công suất: ${r.action === 'CLOSE' ? 'đóng' : `chỉ nhận từ ${r.minStay} đêm`} kênh hoa hồng từ ${pct(r.minCommissionBp)}, xét ${r.horizonDays} ngày tới`;
              return (
                <li key={r.id} className={cn('flex flex-wrap items-center justify-between gap-2 py-1.5', !r.isActive && 'text-muted-foreground line-through')}>
                  <span>{summary}{r.note ? ` · ${r.note}` : ''}<span className="ml-2 text-xs text-muted-foreground">{r.createdBy} · đang đóng {r.openClosures} đêm-kênh</span></span>
                  {r.isActive && <RuleOff pid={pid} id={r.id} summary={summary} />}
                </li>
              );
            })}
          </ul>
        )}
        <AddSheet label="Thêm quy tắc đóng kênh"><RuleForm pid={pid} /></AddSheet>
      </section>

      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Hoa hồng từng kênh</h2>
        <p className="text-xs text-muted-foreground">Chỉ kênh OTA và đại lý. Kênh chưa khai hoa hồng thì không bị đóng tự động.</p>
        <ul className="divide-y text-sm">
          {paid.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className={cn(!c.isActive && 'text-muted-foreground')}>{c.name} <span className="text-xs text-muted-foreground">{c.kind === 'OTA' ? 'OTA' : 'đại lý'} · {COMMISSION_TIER_LABEL[c.tier]}</span></span>
              <CommissionInput pid={pid} name={c.name} value={c.commissionBp} />
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Đặt phòng nhận từ kênh đang đóng (30 ngày qua trở đi)</h2>
        {board.leaks.length === 0 ? <p className={ui.empty}>Không có.</p> : (
          <ul className="divide-y text-sm">
            {board.leaks.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 py-1.5"><Link className="underline" href={`/reservations/${r.id}`}>{r.code}</Link><span className="text-muted-foreground">{r.channel} · {fmtDate(r.checkIn)} → {fmtDate(r.checkOut)} · nhập {fmtDateTime(r.createdAt)} bởi {r.createdBy ?? '—'}</span></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
