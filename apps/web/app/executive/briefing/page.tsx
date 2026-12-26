import { FilterForm } from '@/components/pms/filter-form';
import { fmtDate } from '@lc/shared';
import type { Me } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { DateInput } from '@/components/pms/date-input';
import { hasPermAt } from '@/lib/perm';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { TargetForm } from './target-form';

type Briefing = {
  date: string; yesterday: string; properties: { id: string; name: string; shortName: string | null }[];
  revenue: { propertyId: string; total: string; target: string | null; achievedPct: number | null; byStream: { stream: string; amount: string }[] }[];
  collections: { propertyId: string; total: string; byMethod: { method: string; label: string; amount: string }[] }[];
  today: { propertyId: string; arrivals: number; arrivalRooms: number; departures: number; vips: { code: string; name: string; vip: string; arriving: boolean }[]; groups: { code: string; name: string; rooms: number }[] }[];
  flags: { propertyId: string; kind: string; severity: 'HIGH' | 'MEDIUM'; text: string }[];
};

/** Phase 99: bản tin điều hành buổi sáng (cũng gửi email 07:30) */
export default async function BriefingPage(props: { searchParams: Promise<{ date?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await api<Me>('/auth/me');
  if (!hasPermAt(me, 'BI.BRIEFING')) return <EmptyState title="Chỉ quản lý và kế toán xem bản tin điều hành" />;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date ?? '') ? searchParams.date : undefined;
  const b = await api<Briefing>(`/bi/morning-briefing${date ? `?date=${date}` : ''}`);
  const name = (pid: string) => b.properties.find((p) => p.id === pid)?.name ?? pid;
  const isManager = me.roles.some((r) => r.role === 'ADMIN' || r.role === 'MANAGER');
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Bản tin sáng" meta={`Ngày ${fmtDate(b.date)}, gửi lúc 07:30`} description="Doanh thu hôm qua so chỉ tiêu, tiền thu, khách đến đi hôm nay và cờ đỏ cần xử lý. Bản tin tự gửi email lúc 07:30." />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <DateInput aria-label="Ngày" name="date" defaultValue={b.date} className="w-32 rounded-md border border-border px-2 py-1" />
      </FilterForm>
      <section className="space-y-2">
        <h2 className="font-medium">Cờ đỏ ({b.flags.length})</h2>
        {b.flags.length ? (
          <ul className="space-y-1 text-sm">{b.flags.map((f, i) => <li key={i} className={cn('rounded-md border p-2', f.severity === 'HIGH' ? 'border-destructive/40 bg-destructive/5' : 'border-warning/40 bg-warning/5')}>{f.text}</li>)}</ul>
        ) : <p className={ui.empty}>Không có cờ đỏ.</p>}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Doanh thu thuần ngày {fmtDate(b.yesterday)}</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 max-lg:min-w-[10rem]">Cơ sở</th><th className="px-3 py-2 text-right">Doanh thu</th><th className="px-3 py-2 text-right">Chỉ tiêu ngày</th><th className="px-3 py-2 text-right">Đạt</th><th className="px-3 py-2">Theo dòng</th><th className="px-3 py-2 text-right">Tiền thu</th></tr></thead>
            <tbody>
              {b.revenue.map((r) => {
                const c = b.collections.find((x) => x.propertyId === r.propertyId);
                return (
                  <tr key={r.propertyId} className="border-t border-border align-top">
                    <td className="px-3 py-2">{name(r.propertyId)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(r.total)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.target ? money(r.target) : '—'}</td>
                    <td className={cn('px-3 py-2 text-right tabular-nums', r.achievedPct !== null && r.achievedPct < 80 && 'text-destructive')}>{r.achievedPct !== null ? `${r.achievedPct}%` : '—'}</td>
                    <td className="px-3 py-2 text-xs">{r.byStream.filter((s) => s.amount !== '0').map((s) => `${s.stream} ${money(s.amount)}`).join(', ') || '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c ? money(c.total) : '—'}<div className="text-xs text-muted-foreground">{c?.byMethod.map((m) => `${m.label} ${money(m.amount)}`).join(', ')}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Hôm nay {fmtDate(b.date)}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {b.today.map((t) => (
            <div key={t.propertyId} className="rounded-lg border border-border p-3 text-sm">
              <div className="font-medium">{name(t.propertyId)}</div>
              <div>{t.arrivals} đặt phòng đến ({t.arrivalRooms} phòng), {t.departures} đi</div>
              {t.vips.map((v) => <div key={v.code} className="text-xs">VIP {v.vip}: {v.name} ({v.code}){v.arriving ? ', đến hôm nay' : ', đang ở'}</div>)}
              {t.groups.map((g) => <div key={g.code} className="text-xs">Đoàn: {g.name} ({g.code}), {g.rooms} phòng</div>)}
            </div>
          ))}
        </div>
      </section>
      {isManager && (
        <section className="space-y-2">
          <h2 className="font-medium">Chỉ tiêu doanh thu tháng</h2>
          <p className="text-xs text-muted-foreground">Doanh thu thuần (trước phí phục vụ, VAT). Chỉ tiêu ngày = chỉ tiêu tháng chia số ngày trong tháng.</p>
          <TargetForm properties={b.properties} month={b.yesterday.slice(0, 7)} />
        </section>
      )}
    </div>
  );
}
