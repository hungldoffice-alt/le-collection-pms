import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, GUARANTEE_LABEL, type GuaranteeKind, codeLabel } from '@lc/shared';
import Link from 'next/link';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, Money, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { ReconfirmButtons, RiskScanButton } from './reconfirm';
import { ui } from '@/lib/ui';

type Row = { id: string; code: string; guestName: string; channel: string; checkIn: string; checkOut: string; overbooked: boolean; rooms: { roomType: string; count: number }[]; roomTotal: string; paid: string; guarantee: GuaranteeKind; leadDays: number; priorNoShows: number; reconfirmStatus: string | null; score: number; tier: 'LOW' | 'MEDIUM' | 'HIGH'; tierLabel: string; factors: { key: string; label: string; points: number }[] };
type Risk = { from: string; to: string; businessDate: string; cuts: { medium: number; high: number }; prob: { LOW: number; MEDIUM: number; HIGH: number }; summary: { total: number; high: number; medium: number; low: number; pendingReconfirm: number }; forecast: { date: string; roomType: string; expected: number; cushion: number }[]; rows: Row[] };

const TIER_TONE: Record<string, string> = { HIGH: 'bg-destructive/10 text-destructive', MEDIUM: 'bg-warning/15 text-warning', LOW: 'bg-success/10 text-success' };
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Phase 118: khách sắp đến theo rủi ro không đến, việc gọi xác nhận lại, số phòng dự kiến trống do khách không đến */
export default async function NoShowRiskPage(props0: { searchParams: Promise<{ property?: string; from?: string }> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => p.kind !== 'SPA' && p.kind !== 'RESTAURANT' && me.roles.some((r) => (r.role === 'ADMIN' || ['FRONT_OFFICE', 'MANAGER', 'SALES'].includes(r.role)) && (r.propertyId === null || r.propertyId === p.id)));
  if (!mine.length) return <EmptyState title="Chỉ lễ tân, quản lý, kinh doanh xem rủi ro không đến" />;
  const pid = mine.find((p) => p.id === sp.property)?.id ?? mine[0].id;
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : undefined;
  const risk = await api<Risk>(`/properties/${pid}/arrivals/risk${from ? `?from=${from}&to=${addDays(from, 7)}` : ''}`);
  const canCall = hasPermAt(me, 'FO.RES.RECONFIRM', pid);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Khách có thể không đến"
        description={`Điểm tính từ: bảo đảm thanh toán (trả trước, cọc, công nợ đại lý), kênh đặt, đặt trước bao lâu, số lần không đến trước đây, đã xác nhận lại chưa. Từ ${risk.cuts.medium} điểm là vừa, từ ${risk.cuts.high} điểm là cao. Khách rủi ro cao đến trong 2 ngày tới được đưa vào danh sách cần gọi xác nhận lại.`}
      />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" defaultValue={pid} aria-label="Cơ sở" className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        {canCall && <RiskScanButton pid={pid} />}
        <Link className={ui.link} href={`/no-show-risk?property=${pid}&from=${addDays(risk.from, 8)}`}>8 ngày sau ›</Link>
      </FilterForm>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Khách đến', risk.summary.total, ''],
          ['Rủi ro cao', risk.summary.high, 'text-destructive'],
          ['Rủi ro vừa', risk.summary.medium, 'text-warning'],
          ['Cần gọi xác nhận', risk.summary.pendingReconfirm, 'text-destructive'],
        ].map(([k, v, tone]) => <div key={k as string} className="rounded-xl border bg-card p-3"><div className="text-xs text-muted-foreground">{k}</div><div className={cn('text-2xl font-semibold tabular-nums', tone as string)}>{v}</div></div>)}
      </div>

      <section className="space-y-2">
        <h2 className="font-medium">Khách đến {fmtDate(risk.from)} → {fmtDate(risk.to)}, rủi ro cao trước</h2>
        {risk.rows.length === 0 ? <p className={ui.empty}>Không có khách đến đã xác nhận trong khoảng này.</p> : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-left">Đặt phòng</th><th className="px-2 py-1.5 text-left">Đến</th><th className="px-2 py-1.5 text-left">Kênh</th><th className="px-2 py-1.5 text-right">Đã trả / tiền phòng</th><th className="px-2 py-1.5 text-left">Rủi ro</th><th className="max-lg:min-w-[14rem] px-2 py-1.5 text-left">Lý do</th><th className="px-2 py-1.5 text-left">Xác nhận lại</th></tr></thead>
              <tbody>
                {risk.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="px-2 py-1.5"><Link className="underline" href={`/reservations/${r.id}`}>{r.code}</Link><div className="text-xs text-muted-foreground">{r.guestName} · {r.rooms.map((x) => `${x.count} ${x.roomType}`).join(', ')}{r.overbooked ? ' · bán vượt' : ''}</div></td>
                    <td className="whitespace-nowrap px-2 py-1.5">{fmtDate(r.checkIn)}</td>
                    <td className="px-2 py-1.5">{codeLabel(r.channel)}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right"><Money value={r.paid} /> / <Money value={r.roomTotal} /><div className="text-xs text-muted-foreground">{GUARANTEE_LABEL[r.guarantee]}</div></td>
                    <td className="px-2 py-1.5"><span className={cn('rounded px-1.5 py-0.5 text-xs font-medium', TIER_TONE[r.tier])}>{r.tierLabel} · {r.score}</span></td>
                    <td className="px-2 py-1.5 text-xs text-muted-foreground">{r.factors.filter((f) => f.points !== 0).map((f) => `${f.label} (${f.points > 0 ? '+' : ''}${f.points})`).join('; ')}</td>
                    <td className="px-2 py-1.5">{canCall ? <ReconfirmButtons id={r.id} status={r.reconfirmStatus} /> : r.reconfirmStatus ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Số phòng dự kiến trống do khách không đến</h2>
        <p className="text-xs text-muted-foreground">Mỗi phòng góp xác suất theo bậc: thấp {risk.prob.LOW}%, vừa {risk.prob.MEDIUM}%, cao {risk.prob.HIGH}%. Giới hạn bán vượt mỗi đêm không được vượt số làm tròn xuống. <Link className="underline" href={`/overbook?property=${pid}`}>Bán vượt</Link></p>
        {risk.forecast.length === 0 ? <p className={ui.empty}>Chưa có.</p> : (
          <ul className="grid gap-1 text-sm sm:grid-cols-3">
            {risk.forecast.map((f) => <li key={`${f.date}|${f.roomType}`} className="flex justify-between gap-2 rounded border px-2 py-1"><span>{fmtDate(f.date)} · {f.roomType}</span><span className="tabular-nums">{f.expected.toString().replace('.', ',')} → {f.cushion} phòng</span></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
