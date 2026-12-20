import { addDays, fmtDate } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { hasPermAt } from '@/lib/perm';
import { money } from '@/lib/format';
import { NewTransferForm, TransferActions, VehicleForm, type Driver, type Vehicle } from './forms';

type Job = {
  id: string; direction: 'PICKUP' | 'DROPOFF'; location: string; place: string | null; flightNumber: string | null; scheduledAt: string; endsAt: string;
  passengerCount: number; luggageCount: number; guestName: string; price: string; complimentary: boolean; compReason: string | null; status: string; note: string | null;
  vehicleId: string | null; driverId: string | null; vehicle: { code: string; name: string; plate: string | null; seats: number } | null; driver: { fullName: string } | null; reservation: { code: string; status: string } | null;
};
const STATUS: Record<string, string> = { REQUESTED: 'Chưa xếp xe', ASSIGNED: 'Đã xếp xe', DONE: 'Hoàn tất', CANCELLED: 'Đã huỷ', NO_SHOW: 'Khách không đến' };
const time = (s: string) => new Date(new Date(s).getTime() + 7 * 3600e3).toISOString().slice(11, 16);
const dayOf = (s: string) => new Date(new Date(s).getTime() + 7 * 3600e3).toISOString().slice(0, 10);

/** Phase 45: điều phối đưa đón sân bay / bến tàu */
export default async function TransfersPage(
  props0: { searchParams: Promise<{ property?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const ok = (pid: string) => me.roles.some((r) => ['ADMIN', 'MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT'].includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => ok(p.id) && p.kind !== 'SPA' && p.kind !== 'RESTAURANT');
  const prop = mine.find((p) => p.id === searchParams.property) ?? mine[0];
  if (!prop) return <EmptyState title="Chỉ lễ tân, quản lý xem được lịch đưa đón" />;
  const pid = prop.id;
  const today = prop.businessDate.slice(0, 10);
  const valid = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  const from = valid(searchParams.from) ?? today;
  const to = valid(searchParams.to) ?? addDays(from, 2);
  const [jobs, vehicles, drivers, fleet] = await Promise.all([
    api<Job[]>(`/properties/${pid}/transfers?from=${from}&to=${to}`),
    api<Vehicle[]>(`/properties/${pid}/vehicles`),
    api<Driver[]>(`/properties/${pid}/transfer-drivers`).catch(() => [] as Driver[]),
    api<{ rows: { vehicleId: string; lastOdometer: number | null }[] }>(`/properties/${pid}/fleet/report?from=${today}&to=${today}`).catch(() => ({ rows: [] })),
  ]);
  const lastOdo = new Map(fleet.rows.map((r) => [r.vehicleId, r.lastOdometer]));
  const canEdit = hasPermAt(me, 'FO.TRANSFER', pid) || me.roles.some((r) => r.role === 'ADMIN');
  const canConfig = hasPermAt(me, 'FO.TRANSFER.CONFIG', pid) || me.roles.some((r) => r.role === 'ADMIN');
  const canComp = hasPermAt(me, 'FO.TRANSFER.COMP', pid) || me.roles.some((r) => r.role === 'ADMIN');
  const days = [...new Set(jobs.map((j) => dayOf(j.scheduledAt)))];
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Đưa đón sân bay, bến tàu"
        description="Lịch đón, tiễn sân bay / bến tàu theo đặt phòng. Hệ thống chặn xếp một xe hoặc một tài xế cho hai chuyến trùng giờ và xếp quá số chỗ, số hành lý của xe. Hoàn tất chuyến thì nhập công tơ mét đầu và cuối."
        actions={<a className={ui.small} href={`/transfers/fleet?property=${pid}`}>Đội xe, nhiên liệu</a>}
      />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/transfers?property=${id}`} />}
      <form action="/transfers" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="property" value={pid} />
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Từ ngày<DateInput name="from" defaultValue={from} className={cn(ui.input, 'w-40')} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Đến ngày<DateInput name="to" defaultValue={to} className={cn(ui.input, 'w-40')} /></label>
        <button className={ui.small}>Xem</button>
      </form>
      {jobs.length === 0 ? <p className="text-sm text-muted-foreground">Không có chuyến trong khoảng ngày này.</p> : days.map((d) => (
        <section key={d} className="space-y-2">
          <h2 className="font-medium">{fmtDate(d)}</h2>
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {jobs.filter((j) => dayOf(j.scheduledAt) === d).map((j) => (
              <li key={j.id} className="space-y-1 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold tabular-nums">{time(j.scheduledAt)}–{time(j.endsAt)}</span>
                  <span>{j.direction === 'PICKUP' ? 'Đón' : 'Tiễn'} {j.place ?? (j.location === 'PIER' ? 'bến tàu' : j.location === 'AIRPORT' ? 'sân bay' : '')}{j.flightNumber ? ` · ${j.flightNumber}` : ''}</span>
                  <span className="font-medium">{j.guestName}</span>
                  {j.reservation && <a className="text-primary underline-offset-2 hover:underline" href={`/reservations?q=${j.reservation.code}`}>{j.reservation.code}</a>}
                  <span className="text-muted-foreground">{j.passengerCount} khách, {j.luggageCount} kiện</span>
                  <span className="ml-auto text-xs">{STATUS[j.status] ?? j.status}</span>
                </div>
                <div className="text-muted-foreground">
                  {j.vehicle ? `Xe ${j.vehicle.code} ${j.vehicle.name}${j.vehicle.plate ? ` (${j.vehicle.plate})` : ''}` : 'Chưa xếp xe'}{j.driver ? `, tài xế ${j.driver.fullName}` : ''}.{' '}
                  {j.complimentary ? `Miễn phí: ${j.compReason}` : Number(j.price) ? `Phí ${money(j.price)} ₫ ghi folio khi hoàn tất` : 'Không thu phí'}
                  {j.note && <span className="block whitespace-pre-line text-xs">{j.note}</span>}
                </div>
                {canEdit && <TransferActions id={j.id} status={j.status} vehicleId={j.vehicleId} driverId={j.driverId} vehicles={vehicles} drivers={drivers} lastOdometer={j.vehicleId ? lastOdo.get(j.vehicleId) ?? null : null} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {canEdit && (
        <section className="space-y-2">
          <h2 className="font-medium">Lập chuyến mới</h2>
          <NewTransferForm pid={pid} today={today} vehicles={vehicles} drivers={drivers} canComp={canComp} />
        </section>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Xe</h2>
        {vehicles.length === 0 ? <p className="text-sm text-muted-foreground">Chưa khai báo xe.</p> : (
          <ul className="flex flex-wrap gap-2 text-sm">{vehicles.map((x) => <li key={x.id} className="rounded-md border border-border px-2 py-1">{x.code} · {x.name}{x.plate ? ` · ${x.plate}` : ''} · {x.seats} chỗ{x.luggage ? `, ${x.luggage} kiện` : ''}{x.fuelBaselineL100 ? ` · ${x.fuelBaselineL100} L/100 km` : ''}{x.trackOdometer === false ? ' · không ghi công tơ' : ''}{!x.isActive && ' (ngừng)'}</li>)}</ul>
        )}
        {canConfig && <VehicleForm pid={pid} />}
      </section>
    </div>
  );
}
