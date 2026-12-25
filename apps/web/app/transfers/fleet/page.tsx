import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm } from '@/components/pms/filter-form';
import { fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { DateInput } from '@/components/pms/date-input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { hasPermAt } from '@/lib/perm';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { FuelForm, RouteForm, TripForm, VehicleFleetEdit, VoidButton, type FleetRoute, type FleetVehicle } from './fleet-client';

type ReportRow = {
  vehicleId: string; code: string; name: string; plate: string | null; isActive: boolean; trackOdometer: boolean; baseline: number | null; lastOdometer: number | null;
  trips: number; km: number; gapKm: number; gapTrips: number; overBaselineTrips: number; fills: number; liters: number; amount: string; segments: number; l100: number | null; variancePct: number | null; flagged: boolean; flaggedSegments: number;
};
type Report = { config: { routeTolerancePct: number; gapToleranceKm: number; maxTripKm: number; fuelVariancePct: number }; rows: ReportRow[] };
type Trip = {
  id: string; purpose: 'TRANSFER' | 'LOGISTICS' | 'OTHER'; startedAt: string; odometerStart: number; odometerEnd: number; distanceKm: number; expectedKm: string | null; overBaseline: boolean; gapKm: number;
  stops: string | null; driverName: string | null; voidedAt: string | null; voidReason: string | null; vehicle: { code: string; name: string }; route: { code: string; name: string } | null; transferJob: { guestName: string; direction: string } | null;
};
type Fuel = { id: string; filledAt: string; odometer: number; liters: string; amount: string; fullTank: boolean; station: string | null; receiptNo: string | null; voidedAt: string | null; voidReason: string | null; vehicle: { code: string; name: string } };
const PURPOSE: Record<string, string> = { TRANSFER: 'Đưa đón', LOGISTICS: 'Hậu cần', OTHER: 'Việc khác' };

/** Phase 114: đội xe: công tơ mét theo chuyến, km không có chuyến, chuyến vượt tuyến chuẩn, nhiên liệu đầy bình đến đầy bình */
export default async function FleetPage(
  props0: { searchParams: Promise<{ property?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const ok = (pid: string) => me.roles.some((r) => ['ADMIN', 'MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT'].includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => ok(p.id) && p.kind !== 'SPA' && p.kind !== 'RESTAURANT');
  const prop = mine.find((p) => p.id === searchParams.property) ?? mine[0];
  if (!prop) return <EmptyState title="Chỉ lễ tân, kế toán, quản lý xem được đội xe" />;
  const pid = prop.id;
  const today = prop.businessDate.slice(0, 10);
  const valid = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  const from = valid(searchParams.from) ?? `${today.slice(0, 7)}-01`;
  const to = valid(searchParams.to) ?? today;
  const q = `from=${from}&to=${to}`;
  const [vehicles, routes, report, trips, fuel] = await Promise.all([
    api<FleetVehicle[]>(`/properties/${pid}/vehicles`).catch(() => [] as FleetVehicle[]),
    api<FleetRoute[]>(`/properties/${pid}/fleet/routes`).catch(() => [] as FleetRoute[]),
    api<Report>(`/properties/${pid}/fleet/report?${q}`).catch(() => null),
    api<Trip[]>(`/properties/${pid}/fleet/trips?${q}`).catch(() => [] as Trip[]),
    api<Fuel[]>(`/properties/${pid}/fleet/fuel?${q}`).catch(() => [] as Fuel[]),
  ]);
  const admin = me.roles.some((r) => r.role === 'ADMIN');
  const canConfig = admin || hasPermAt(me, 'FO.TRANSFER.CONFIG', pid);
  const canTrip = admin || hasPermAt(me, 'FLEET.TRIP', pid);
  const canFuel = admin || hasPermAt(me, 'FLEET.FUEL', pid);
  const lastOdometer = Object.fromEntries((report?.rows ?? []).map((r) => [r.vehicleId, r.lastOdometer]));
  const cfg = report?.config;
  const rows = report?.rows ?? [];
  const totalKm = rows.reduce((a, r) => a + r.km, 0);
  const gapKm = rows.reduce((a, r) => a + r.gapKm, 0);
  const flagged = rows.filter((r) => r.flagged).length;

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Đội xe, nhiên liệu"
        description="Mỗi chuyến ghi công tơ mét đầu và cuối. Công tơ đầu cao hơn chuyến trước là km chạy không có chuyến; chuyến dài hơn tuyến chuẩn và tiêu hao vượt định mức được đánh dấu để kiểm tra."
        actions={<a className={ui.small} href={`/transfers?property=${pid}`}>Lịch đưa đón</a>}
      />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/transfers/fleet?property=${id}`} />}
      <FilterForm className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="property" value={pid} />
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Từ ngày<DateInput name="from" defaultValue={from} className={cn(ui.input, 'w-40')} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Đến ngày<DateInput name="to" defaultValue={to} className={cn(ui.input, 'w-40')} /></label>
      </FilterForm>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Km theo chuyến" value={totalKm.toLocaleString('vi-VN')} />
        <Stat label="Km không có chuyến" value={gapKm.toLocaleString('vi-VN')} tone={gapKm > 0 ? 'down' : undefined} sub={cfg ? `cho phép lệch ${cfg.gapToleranceKm} km mỗi lần` : undefined} />
        <Stat label="Chuyến vượt tuyến chuẩn" value={rows.reduce((a, r) => a + r.overBaselineTrips, 0)} sub={cfg ? `trên ${cfg.routeTolerancePct}%` : undefined} />
        <Stat label="Xe vượt định mức xăng" value={flagged} tone={flagged ? 'down' : undefined} sub={cfg ? `trên ${cfg.fuelVariancePct}%` : undefined} />
      </div>

      <section className="space-y-2">
        <h2 className="font-medium">Theo xe</h2>
        {rows.length === 0 ? <p className={ui.empty}>Chưa khai báo xe. Thêm xe ở trang Đưa đón.</p> : (
          <Table>
            <TableHeader><TableRow><TableHead>Xe</TableHead><TableHead className="text-right">Chuyến</TableHead><TableHead className="text-right">Km</TableHead><TableHead className="text-right">Km không có chuyến</TableHead><TableHead className="text-right">Lít / tiền</TableHead><TableHead className="text-right">L/100 km</TableHead><TableHead className="text-right">Công tơ cuối</TableHead>{canConfig && <TableHead>Định mức</TableHead>}</TableRow></TableHeader>
            <TableBody>
              {rows.map((r) => {
                const v = vehicles.find((x) => x.id === r.vehicleId);
                return (
                  <TableRow key={r.vehicleId} className={cn(!r.isActive && 'text-muted-foreground')}>
                    <TableCell>{r.code} · {r.name}{r.plate ? ` · ${r.plate}` : ''}{!r.trackOdometer && <Badge variant="outline" className="ml-2">Không ghi công tơ</Badge>}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.trips}{r.overBaselineTrips > 0 && <span className="block text-xs text-warning">{r.overBaselineTrips} vượt tuyến</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.km.toLocaleString('vi-VN')}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', r.gapTrips > 0 && 'text-destructive')}>{r.gapKm.toLocaleString('vi-VN')}{r.gapTrips > 0 && <span className="block text-xs">{r.gapTrips} lần quá {cfg?.gapToleranceKm} km</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.liters} L<span className="block text-xs text-muted-foreground">{money(r.amount)} ₫</span></TableCell>
                    <TableCell className={cn('text-right tabular-nums', r.flagged && 'font-semibold text-destructive')}>
                      {r.l100 ?? '–'}
                      <span className="block text-xs text-muted-foreground">{r.baseline !== null ? `định mức ${r.baseline}${r.variancePct !== null ? `, ${r.variancePct > 0 ? '+' : ''}${r.variancePct}%` : ''}` : 'chưa có định mức'}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.lastOdometer?.toLocaleString('vi-VN') ?? '–'}</TableCell>
                    {canConfig && <TableCell>{v && <VehicleFleetEdit v={v} />}</TableCell>}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Chuyến xe</h2>
        {canTrip && vehicles.some((v) => v.isActive) && <AddSheet label="Ghi chuyến xe"><TripForm pid={pid} vehicles={vehicles} routes={routes} lastOdometer={lastOdometer} /></AddSheet>}
        {trips.length === 0 ? <p className={ui.empty}>Không có chuyến trong khoảng ngày này.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {trips.map((t) => (
              <li key={t.id} className={cn('flex flex-wrap items-center gap-2 p-3', t.voidedAt && 'text-muted-foreground line-through')}>
                <span className="tabular-nums">{fmtDateTime(t.startedAt)}</span>
                <span className="font-medium">{t.vehicle.code}</span>
                <span>{PURPOSE[t.purpose]}{t.transferJob ? `: ${t.transferJob.direction === 'PICKUP' ? 'đón' : 'tiễn'} ${t.transferJob.guestName}` : ''}{t.stops ? ` · ${t.stops}` : ''}</span>
                <span className="tabular-nums text-muted-foreground">{t.odometerStart.toLocaleString('vi-VN')} → {t.odometerEnd.toLocaleString('vi-VN')}</span>
                <span className="font-semibold tabular-nums">{t.distanceKm} km</span>
                {t.route && <span className="text-xs text-muted-foreground">tuyến {t.route.code}: {Number(t.expectedKm)} km</span>}
                {t.overBaseline && !t.voidedAt && <Badge variant="warning">Dài hơn tuyến chuẩn</Badge>}
                {cfg && t.gapKm > cfg.gapToleranceKm && !t.voidedAt && <Badge variant="destructive">{t.gapKm} km không có chuyến trước đó</Badge>}
                {t.voidedAt && <span className="text-xs no-underline">Đã huỷ: {t.voidReason}</span>}
                {canConfig && !t.voidedAt && <span className="ml-auto"><VoidButton kind="trip" id={t.id} subject={`${t.vehicle.code} · ${t.odometerStart} → ${t.odometerEnd}`} /></span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Đổ nhiên liệu</h2>
        {canFuel && vehicles.some((v) => v.isActive) && <AddSheet label="Ghi lần đổ nhiên liệu"><FuelForm pid={pid} vehicles={vehicles} /></AddSheet>}
        {fuel.length === 0 ? <p className={ui.empty}>Không có lần đổ nhiên liệu trong khoảng ngày này.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {fuel.map((f) => (
              <li key={f.id} className={cn('flex flex-wrap items-center gap-2 p-3', f.voidedAt && 'text-muted-foreground line-through')}>
                <span className="tabular-nums">{fmtDateTime(f.filledAt)}</span>
                <span className="font-medium">{f.vehicle.code}</span>
                <span className="tabular-nums">{f.liters} L · {money(f.amount)} ₫</span>
                <span className="tabular-nums text-muted-foreground">công tơ {f.odometer.toLocaleString('vi-VN')}</span>
                {!f.fullTank && <Badge variant="outline">Không đầy bình</Badge>}
                {f.station && <span className="text-xs text-muted-foreground">{f.station}{f.receiptNo ? ` · HĐ ${f.receiptNo}` : ''}</span>}
                {f.voidedAt && <span className="text-xs">Đã huỷ: {f.voidReason}</span>}
                {canConfig && !f.voidedAt && <span className="ml-auto"><VoidButton kind="fuel" id={f.id} subject={`${f.vehicle.code} · ${f.liters} L ở ${f.odometer}`} /></span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Tuyến chuẩn</h2>
        {routes.length === 0 ? <p className={ui.empty}>Chưa có tuyến. Đặt mã AIRPORT hoặc PIER để chuyến đưa đón tự đối chiếu theo nơi đón.</p> : (
          <ul className="flex flex-wrap gap-2 text-sm">{routes.map((r) => <li key={r.id} className={cn('rounded-md border border-border px-2 py-1', !r.isActive && 'text-muted-foreground')}>{r.code} · {r.name} · {Number(r.expectedKm)} km{!r.isActive && ' (ngừng)'}</li>)}</ul>
        )}
        {canConfig && <AddSheet label="Thêm tuyến"><RouteForm pid={pid} /></AddSheet>}
        <p className="text-xs text-muted-foreground">Khoảng ngày tính theo giờ Việt Nam. Một chuyến dài quá {cfg?.maxTripKm ?? 400} km bị chặn để tránh gõ nhầm công tơ.</p>
      </section>
    </div>
  );
}
