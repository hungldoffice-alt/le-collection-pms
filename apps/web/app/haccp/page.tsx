import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { addDays, fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { DateInput } from '@/components/pms/date-input';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { AckForm, DiscardButton, SampleForm, StepForm } from './haccp-client';

type Step = { step: string; label: string; done: boolean; passed: boolean | null; checkedBy: string | null; checkedAt: string | null };
type Day = {
  date: string; mealEnds: Record<string, string>;
  meals: { meal: string; label: string; ended: boolean; steps: Step[]; samples: number; complete: boolean }[];
  logs: { id: string; meal: string; step: string; passed: boolean; items: { item: string; ok: boolean; note: string | null }[]; tempC: string | null; notes: string | null; checkedBy: string; checkedAt: string }[];
  samples: { id: string; meal: string; dishName: string; sampledBy: string; sampledAt: string; retainUntil: string; storageTempC: string | null; discardedAt: string | null; discardedBy: string | null; canDiscard: boolean }[];
  alerts: { id: string; meal: string; kind: string; message: string; ackedBy: string | null; ackedAt: string | null }[];
};
type Outlet = { id: string; name: string; isActive: boolean };

/** Phase 86: sổ kiểm thực 3 bước và lưu mẫu thức ăn 24 giờ */
export default async function HaccpPage(
  props0: { searchParams: Promise<{ p?: string; property?: string; date?: string; o?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'POS.HACCP', p.id));
  if (!mine.length) return <EmptyState title="Chỉ bếp, nhà hàng và quản lý dùng sổ kiểm thực" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const date = searchParams.date && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date) ? searchParams.date : today;
  const outlets = (await api<Outlet[]>(`/properties/${pid}/fnb/outlets`).catch(() => [] as Outlet[])).filter((o) => o.isActive);
  const outletId = outlets.find((o) => o.id === searchParams.o)?.id;
  const day = await api<Day>(`/properties/${pid}/food-safety?date=${date}${outletId ? `&outletId=${outletId}` : ''}`);
  const isManager = me.roles.some((r) => r.role === 'MANAGER' && (r.propertyId === pid || r.propertyId === null)) || me.roles.some((r) => r.role === 'ADMIN');
  const writable = date >= addDays(today, -1) && date <= today;
  const hhmm = (iso: string) => fmtDateTime(iso).slice(-5);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Sổ kiểm thực 3 bước" description="Mỗi bữa ghi đủ 3 bước: kiểm tra trước chế biến (nguyên liệu), trong chế biến, trước khi ăn; và lưu mẫu từng món tối thiểu 24 giờ. Sổ đã lưu không sửa, không xoá được; ghi sai thì ghi thêm lần kiểm mới. Sau giờ kết thúc bữa, thiếu bước hoặc thiếu mẫu sẽ báo quản lý." />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        {outlets.length > 0 && <select name="o" aria-label="Bếp" defaultValue={outletId ?? ''} className="rounded-md border border-border bg-background px-2 py-1"><option value="">Bếp chung</option>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}
        <DateInput aria-label="Ngày" name="date" defaultValue={date} className="rounded-md border border-border bg-background px-2 py-1" />
      </FilterForm>
      {day.alerts.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Cảnh báo</h2>
          <ul className="space-y-1 text-sm">
            {day.alerts.map((a) => (
              <li key={a.id} className={cn('rounded-lg border p-2', !a.ackedAt && 'border-destructive/60')}>
                <span>{a.message}</span>
                {a.ackedAt ? <span className="block text-xs text-muted-foreground">Đã xử lý: {a.ackedBy} {fmtDateTime(a.ackedAt)}</span> : isManager && <div className="mt-1"><AckForm pid={pid} id={a.id} /></div>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        {day.meals.map((m) => (
          <section key={m.meal} className={cn('space-y-3 rounded-xl border bg-card p-4 text-sm', m.ended && !m.complete && 'border-warning/60')}>
            <div className="flex items-baseline justify-between">
              <h2 className="font-medium">{m.label}</h2>
              <span className={cn('text-xs', m.complete ? 'text-success' : m.ended ? 'text-warning' : 'text-muted-foreground')}>{m.complete ? 'Đủ 3 bước và mẫu' : m.ended ? 'Đã hết bữa, còn thiếu' : `Kết thúc ${day.mealEnds[m.meal]}`}</span>
            </div>
            <ul className="space-y-2">
              {m.steps.map((s) => (
                <li key={s.step}>
                  <span className={cn(s.done ? (s.passed ? 'text-success' : 'text-destructive') : 'text-muted-foreground')}>{s.label}</span>
                  {s.done && <span className="block text-xs text-muted-foreground">{s.passed ? 'Đạt' : 'Có mục không đạt'} · {s.checkedBy} {s.checkedAt ? hhmm(s.checkedAt) : ''}</span>}
                  {writable && <div className="mt-1"><StepForm pid={pid} date={date} meal={m.meal} step={s.step} label={s.label} outletId={outletId} /></div>}
                </li>
              ))}
            </ul>
            <div className="space-y-1">
              <p className="font-medium">Mẫu lưu ({m.samples})</p>
              {day.samples.filter((x) => x.meal === m.meal).map((x) => (
                <p key={x.id} className="text-xs">{x.dishName}{x.storageTempC ? ` · ${x.storageTempC}°C` : ''} · {x.sampledBy} {hhmm(x.sampledAt)} · {x.discardedAt ? `đã huỷ (${x.discardedBy})` : `lưu đến ${fmtDateTime(x.retainUntil)}`} {x.canDiscard && <DiscardButton pid={pid} id={x.id} />}</p>
              ))}
              {writable && <SampleForm pid={pid} date={date} meal={m.meal} outletId={outletId} />}
            </div>
          </section>
        ))}
      </div>
      {day.logs.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Chi tiết các lần kiểm ngày {fmtDate(date)}</h2>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Giờ</th><th>Bữa</th><th>Bước</th><th>Kết quả</th><th>Nhiệt độ</th><th>Người kiểm</th></tr></thead>
            <tbody>
              {day.logs.map((l) => (
                <tr key={l.id} className="border-t border-border align-top">
                  <td className="py-1">{hhmm(l.checkedAt)}</td>
                  <td>{day.meals.find((m) => m.meal === l.meal)?.label}</td>
                  <td>{day.meals[0].steps.find((s) => s.step === l.step)?.label}</td>
                  <td className={cn(!l.passed && 'text-destructive')}>{l.passed ? 'Đạt' : l.items.filter((i) => !i.ok).map((i) => `${i.item}: ${i.note}`).join('; ')}{l.notes ? <span className="block text-xs text-muted-foreground">{l.notes}</span> : null}</td>
                  <td>{l.tempC ? `${l.tempC}°C` : ''}</td>
                  <td className="text-xs">{l.checkedBy}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      )}
    </div>
  );
}
