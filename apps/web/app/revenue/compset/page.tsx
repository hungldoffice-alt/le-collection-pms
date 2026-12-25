import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { addDays, fmtDate } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AddCompset, RateGrid, ToggleCompset } from './compset-client';

type Compset = { id: string; name: string; reference: string | null; isActive: boolean; _count: { rates: number } };
type Ari = {
  from: string; to: string; rooms: number; corridor: { min: number; max: number }; compsets: { id: string; name: string }[]; outside: number;
  days: { date: string; sold: number; occupancy: number; adr: string | null; revpar: string; compsetAvg: string | null; compsetMin: string | null; compsetMax: string | null; compsetCount: number; rates: { compsetId: string; rate: string }[]; ari: number | null; status: 'BELOW' | 'ABOVE' | 'IN' | null }[];
};

/** Phase 102: giá đối thủ theo đêm, chỉ số ARI, công suất và RevPAR của mình */
export default async function CompsetPage(props0: { searchParams: Promise<{ p?: string; property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'RM.COMPSET', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý xem giá đối thủ" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const [list, ari] = await Promise.all([api<Compset[]>(`/properties/${pid}/compset`), api<Ari>(`/properties/${pid}/compset/ari`)]);
  const dates = Array.from({ length: 14 }, (_, i) => addDays(ari.from, i));
  const initial: Record<string, string> = {};
  for (const d of ari.days) for (const r of d.rates) initial[`${r.compsetId}|${d.date}`] = r.rate;
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Giá đối thủ" description={`ARI = giá bình quân phòng đã bán của mình / giá trung bình đối thủ × 100. Ngoài khoảng ${ari.corridor.min}–${ari.corridor.max} được đánh dấu để xem lại giá. Giá đối thủ nhập tay hoặc dán từ bảng tính; hệ thống không tự lấy giá trên OTA.`} />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
      </FilterForm>
      <section className="space-y-2">
        <h2 className="font-medium">Đối thủ đang theo dõi</h2>
        <ul className="space-y-1 text-sm">
          {list.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2"><span className={cn(!c.isActive && 'text-muted-foreground line-through')}>{c.name}</span><span className="text-xs text-muted-foreground">{c.reference} · {c._count.rates} giá</span><ToggleCompset pid={pid} id={c.id} active={c.isActive} /></li>)}
        </ul>
        <AddCompset pid={pid} />
      </section>
      {ari.compsets.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Nhập giá 14 đêm tới (đồng, gồm thuế phí)</h2>
          <RateGrid pid={pid} dates={dates} compsets={ari.compsets} initial={initial} />
        </section>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">ARI 30 đêm tới ({ari.outside} đêm ngoài hành lang)</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Đêm</th><th className="px-3 py-2 text-right">Công suất</th><th className="px-3 py-2 text-right">ADR mình</th><th className="px-3 py-2 text-right">RevPAR</th><th className="px-3 py-2 text-right">Đối thủ TB (thấp–cao)</th><th className="px-3 py-2 text-right">ARI</th></tr></thead>
            <tbody>
              {ari.days.map((d) => (
                <tr key={d.date} className={cn('border-t border-border', (d.status === 'BELOW' || d.status === 'ABOVE') && 'bg-warning/10')}>
                  <td className="px-3 py-1.5">{fmtDate(d.date)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{d.occupancy}% ({d.sold})</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{d.adr ? money(d.adr) : '—'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{money(d.revpar)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{d.compsetAvg ? `${money(d.compsetAvg)} (${money(d.compsetMin!)}–${money(d.compsetMax!)})` : '—'}</td>
                  <td className={cn('px-3 py-1.5 text-right tabular-nums', d.status === 'BELOW' && 'text-destructive', d.status === 'ABOVE' && 'text-warning')}>{d.ari ?? '—'}{d.status === 'BELOW' ? ' thấp' : d.status === 'ABOVE' ? ' cao' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
