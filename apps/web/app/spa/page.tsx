import Link from 'next/link';
import { vnd, type InHouseGuest, type Me, type Property, type SpaDay } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { AppointmentList, BookingForm } from './spa-client';

const STATUS_CLS: Record<string, string> = {
  BOOKED: 'bg-info/10 border-info/30 text-info',
  CHECKED_IN: 'bg-warning/10 border-warning/30 text-warning',
  IN_PROGRESS: 'bg-property-harmony/10 border-property-harmony/30 text-property-harmony',
  COMPLETED: 'bg-success/10 border-success/30 text-success',
};
const HOUR_PX = 88;

const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const shift = (d: string, n: number) => {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const mins = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);

/** Lịch spa trong ngày: dòng thời gian theo kỹ thuật viên, đặt lịch, đón khách, hoàn tất và thu tiền. */
export default async function SpaPage(props0: { searchParams: Promise<{ property?: string; date?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const spas = props.filter((p) => p.kind === 'SPA' && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = spas.find((p) => p.id === searchParams.property)?.id ?? spas[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán spa nào.</p>;
  const date = searchParams.date && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date) ? searchParams.date : todayVN();
  const [day, inHouse] = await Promise.all([api<SpaDay>(`/properties/${pid}/spa/appointments?date=${date}`), api<InHouseGuest[]>(`/properties/${pid}/spa/in-house`)]);
  const open = mins(day.open);
  const hours = Array.from({ length: (mins(day.close) - open) / 60 }, (_, i) => open / 60 + i);
  const live = day.appointments.filter((a) => a.status !== 'CANCELLED' && a.status !== 'NO_SHOW');
  const name = props.find((p) => p.id === pid)?.name ?? pid;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Lịch spa <span className="text-base font-normal text-muted-foreground sm:text-lg">· {name}</span></h1>
          <p className="text-sm text-muted-foreground">{live.length} lịch hẹn · đã xong {day.summary.completed} · doanh thu {vnd(day.summary.revenue)} ₫</p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Link className="rounded-md border border-border px-3 py-1.5" href={`/spa?property=${pid}&date=${shift(date, -1)}`}>‹</Link>
          <span className="min-w-28 text-center font-medium">{date.split('-').reverse().join('/')}</span>
          <Link className="rounded-md border border-border px-3 py-1.5" href={`/spa?property=${pid}&date=${shift(date, 1)}`}>›</Link>
          <Link className={cn('rounded-md border px-3 py-1.5', date === todayVN() ? 'border-brand bg-brand text-brand-fg' : 'border-border')} href={`/spa?property=${pid}`}>Hôm nay</Link>
        </div>
      </div>

      <div tabIndex={0} role="region" aria-label="Lịch spa" className="overflow-x-auto rounded-lg border border-border">
        <div style={{ width: 128 + hours.length * HOUR_PX }}>
          <div className="flex border-b border-border bg-muted text-xs text-muted-foreground">
            <div className="w-32 shrink-0 px-3 py-2">Kỹ thuật viên</div>
            {hours.map((h) => (
              <div key={h} className="shrink-0 border-l border-border px-1 py-2" style={{ width: HOUR_PX }}>{String(h).padStart(2, '0')}:00</div>
            ))}
          </div>
          {day.therapists.filter((t) => t.isActive).map((t) => (
            <div key={t.id} className="flex border-b border-border last:border-b-0">
              <div className="w-32 shrink-0 px-3 py-3 text-sm font-medium">{t.name}<span className="ml-1 text-xs text-muted-foreground">{t.gender === 'M' ? 'nam' : t.gender === 'F' ? 'nữ' : ''}</span></div>
              <div className="relative h-14 shrink-0" style={{ width: hours.length * HOUR_PX, backgroundImage: `repeating-linear-gradient(to right, transparent 0 ${HOUR_PX - 1}px, hsl(var(--border)) ${HOUR_PX - 1}px ${HOUR_PX}px)` }}>
                {live.filter((a) => a.therapistId === t.id).map((a) => (
                  <div
                    key={a.id}
                    title={`${a.start}–${a.end} ${a.guestName} · ${a.service.name} · ${a.resource.name}`}
                    className={cn('absolute top-1.5 bottom-1.5 overflow-hidden rounded-md border px-2 py-0.5 text-2xs leading-tight', STATUS_CLS[a.status])}
                    style={{ left: ((mins(a.start) - open) / 60) * HOUR_PX + 1, width: ((mins(a.end) - mins(a.start)) / 60) * HOUR_PX - 2 }}
                  >
                    <div className="truncate font-medium">{a.start} {a.guestName}</div>
                    <div className="truncate opacity-80">{a.inHouse ? `Phòng ${a.inHouse.rooms.join(', ')} · ` : ''}{a.service.name}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {[['Đã đặt', 'BOOKED'], ['Đã đón', 'CHECKED_IN'], ['Đang làm', 'IN_PROGRESS'], ['Xong', 'COMPLETED']].map(([l, s]) => (
          <span key={s} className="flex items-center gap-1"><span className={cn('inline-block h-3 w-3 rounded border', STATUS_CLS[s])} />{l}</span>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <BookingForm propertyId={pid} date={date} services={day.services.filter((s) => s.isActive)} therapists={day.therapists.filter((t) => t.isActive)} inHouse={inHouse} />
        <AppointmentList items={day.appointments} />
      </div>
    </div>
  );
}
