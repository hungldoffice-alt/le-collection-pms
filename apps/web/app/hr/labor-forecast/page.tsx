import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { fmtDate } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';

type Dept = { department: 'FO' | 'HK' | 'SPA' | 'FB'; recommended: number; scheduled: number; deviationPct: number | null; rostered: boolean; flagged: boolean };
type Forecast = {
  from: string; to: string; thresholdPct: number;
  weights: { hkCheckoutMin: number; hkStayoverMin: number; shiftMin: number; foMovesPerStaff: number; foMinStaff: number; spaTreatmentMin: number; fnbCoversPerStaff: number };
  days: { date: string; load: { arrivals: number; departures: number; stayovers: number; inHouseGuests: number; spaTreatments: number; eventGuests: number }; departments: Dept[] }[];
};
const DEPT: Record<Dept['department'], string> = { FO: 'Lễ tân', HK: 'Buồng phòng', SPA: 'Spa', FB: 'Ăn uống' };
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** Phase 101: số người cần theo bộ phận 14 ngày tới so với lịch phân ca */
export default async function LaborForecastPage(props0: { searchParams: Promise<{ p?: string; property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'HR.LABOR.FORECAST', p.id));
  if (!mine.length) return <EmptyState title="Chỉ nhân sự và quản lý xem dự báo nhân sự" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const f = await api<Forecast>(`/properties/${pid}/labor-forecast`);
  const w = f.weights;
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Dự báo nhân sự 14 ngày" description={`Số người cần theo khối lượng việc trên sổ đặt phòng: buồng phòng ${w.hkCheckoutMin} phút / phòng khách trả, ${w.hkStayoverMin} phút / phòng ở tiếp, ca ${w.shiftMin} phút; lễ tân ${w.foMovesPerStaff} lượt nhận + trả / người, tối thiểu ${w.foMinStaff}; spa ${w.spaTreatmentMin} phút / liệu trình; ăn uống ${w.fnbCoversPerStaff} khách / người. Lệch quá ${f.thresholdPct}% so với lịch phân ca thì báo quản lý.`} />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <Link href="/hr/headcount" className="rounded-md border border-border px-2 py-1">Cảnh báo nhân sự</Link>
      </FilterForm>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="px-3 py-2">Ngày</th><th className="max-lg:min-w-[13rem] px-3 py-2">Khối lượng việc</th>{(['FO', 'HK', 'SPA', 'FB'] as const).map((d) => <th key={d} className="px-3 py-2 text-right">{DEPT[d]}<div className="font-normal">cần / đã xếp</div></th>)}</tr>
          </thead>
          <tbody>
            {f.days.map((d) => (
              <tr key={d.date} className="border-t border-border align-top">
                <td className="px-3 py-2 whitespace-nowrap">{WD[new Date(d.date + 'T00:00:00Z').getUTCDay()]} {fmtDate(d.date)}</td>
                <td className="px-3 py-2 text-xs">{d.load.arrivals} đến, {d.load.departures} đi, {d.load.stayovers} ở tiếp, {d.load.inHouseGuests} khách{d.load.spaTreatments ? `, ${d.load.spaTreatments} liệu trình` : ''}{d.load.eventGuests ? `, ${d.load.eventGuests} khách sự kiện` : ''}</td>
                {d.departments.map((x) => (
                  <td key={x.department} className={cn('px-3 py-2 text-right tabular-nums', x.flagged && 'bg-destructive/5 font-medium text-destructive')}>
                    {x.recommended} / {x.rostered ? x.scheduled : '—'}
                    {x.rostered && x.deviationPct !== null && <div className="text-xs">{x.deviationPct > 0 ? '+' : ''}{x.deviationPct}%</div>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">"—" là ngày chưa xếp lịch cho bộ phận đó (không báo lệch). Bộ phận lấy theo hồ sơ nhân viên: FO, HK, SPA, FB / KITCHEN.</p>
    </div>
  );
}
