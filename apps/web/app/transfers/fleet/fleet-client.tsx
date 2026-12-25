'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addFuel, addTrip, saveRoute, updateVehicle, voidFuel, voidTrip } from './actions';

export type FleetVehicle = { id: string; code: string; name: string; plate: string | null; seats: number; luggage: number; isActive: boolean; trackOdometer: boolean; fuelBaselineL100: string | null };
export type FleetRoute = { id: string; code: string; name: string; expectedKm: string; isActive: boolean };

function useRun() {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, after?: () => void) => start(async () => { const r = await fn(); setErr(r.error); if (!r.error) after?.(); });
  return { err, busy, go };
}
const int = (v: string) => v.replace(/\D/g, '');
const dec = (v: string) => v.replace(/[^\d.]/g, '').replace(/^(\d*\.\d{0,2}).*$/, '$1');

/** Tuyến chuẩn: số km dự kiến mỗi chuyến (mã AIRPORT, PIER khớp nơi đón của chuyến đưa đón) */
export function RouteForm({ pid }: { pid: string }) {
  const init = { code: '', name: '', expectedKm: '' };
  const [v, setV] = useState(init);
  const { err, busy, go } = useRun();
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className="text-xs">Mã tuyến<input className={cn(ui.input, 'w-32')} placeholder="AIRPORT" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} /></label>
      <label className="text-xs">Tên<input className={cn(ui.input, 'w-56')} placeholder="Khách sạn – sân bay – khách sạn" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      <label className="text-xs">Km cả đi lẫn về<input className={cn(ui.input, 'w-24')} inputMode="decimal" value={v.expectedKm} onChange={(e) => setV({ ...v, expectedKm: dec(e.target.value).replace(/(\.\d).*$/, '$1') })} /></label>
      <GuardButton className={ui.small} disabled={busy || !v.expectedKm} missing={[!v.code && 'mã', !v.name && 'tên']} onClick={() => go(() => saveRoute(pid, v), () => setV(init))}>Lưu tuyến</GuardButton>
      {err && <span className="text-destructive">{err}</span>}
    </div>
  );
}

/** Sửa định mức nhiên liệu và việc ghi công tơ của xe */
export function VehicleFleetEdit({ v }: { v: FleetVehicle }) {
  const [baseline, setBaseline] = useState(v.fuelBaselineL100 ?? '');
  const [track, setTrack] = useState(v.trackOdometer);
  const { err, busy, go } = useRun();
  const dirty = baseline !== (v.fuelBaselineL100 ?? '') || track !== v.trackOdometer;
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <label className="flex items-center gap-1">L/100 km<input className={cn(ui.input, 'w-20')} inputMode="decimal" value={baseline} onChange={(e) => setBaseline(dec(e.target.value))} /></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} />Ghi công tơ</label>
      {dirty && <button className={ui.small} disabled={busy} onClick={() => go(() => updateVehicle(v.id, { code: v.code, name: v.name, ...(v.plate ? { plate: v.plate } : {}), seats: v.seats, luggage: v.luggage, isActive: v.isActive, trackOdometer: track, fuelBaselineL100: baseline || null }))}>Lưu</button>}
      {err && <span className="text-destructive">{err}</span>}
    </span>
  );
}

/** Chuyến hậu cần / việc khác (chuyến đưa đón ghi công tơ khi bấm Hoàn tất ở trang Đưa đón) */
export function TripForm({ pid, vehicles, routes, lastOdometer }: { pid: string; vehicles: FleetVehicle[]; routes: FleetRoute[]; lastOdometer: Record<string, number | null> }) {
  const first = vehicles.find((x) => x.isActive && x.trackOdometer);
  const init = { vehicleId: first?.id ?? '', purpose: 'LOGISTICS', routeId: '', stops: '', driverName: '', odometerStart: first && lastOdometer[first.id] != null ? String(lastOdometer[first.id]) : '', odometerEnd: '', note: '' };
  const [v, setV] = useState(init);
  const { err, busy, go } = useRun();
  const km = v.odometerStart && v.odometerEnd && Number(v.odometerEnd) > Number(v.odometerStart) ? Number(v.odometerEnd) - Number(v.odometerStart) : null;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-4">
        <label className="text-xs">Xe<select className={ui.input} value={v.vehicleId} onChange={(e) => setV({ ...v, vehicleId: e.target.value, odometerStart: lastOdometer[e.target.value] != null ? String(lastOdometer[e.target.value]) : '' })}>{vehicles.filter((x) => x.isActive).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select></label>
        <label className="text-xs">Việc<select className={ui.input} value={v.purpose} onChange={(e) => setV({ ...v, purpose: e.target.value })}><option value="LOGISTICS">Hậu cần (chợ, kho, giao nước)</option><option value="OTHER">Việc khác</option></select></label>
        <label className="text-xs">Tuyến chuẩn<select className={ui.input} value={v.routeId} onChange={(e) => setV({ ...v, routeId: e.target.value })}><option value="">Không theo tuyến</option>{routes.filter((r) => r.isActive).map((r) => <option key={r.id} value={r.id}>{r.code} · {Number(r.expectedKm)} km</option>)}</select></label>
        <label className="text-xs">Tài xế<input className={ui.input} value={v.driverName} onChange={(e) => setV({ ...v, driverName: e.target.value })} /></label>
        <label className="text-xs sm:col-span-2">Điểm dừng<input className={ui.input} placeholder="Chợ Dương Đông, kho nước" value={v.stops} onChange={(e) => setV({ ...v, stops: e.target.value })} /></label>
        <label className="text-xs">Công tơ đầu<input className={ui.input} inputMode="numeric" value={v.odometerStart} onChange={(e) => setV({ ...v, odometerStart: int(e.target.value) })} /></label>
        <label className="text-xs">Công tơ cuối{km !== null ? ` (${km} km)` : ''}<input className={ui.input} inputMode="numeric" value={v.odometerEnd} onChange={(e) => setV({ ...v, odometerEnd: int(e.target.value) })} /></label>
      </div>
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy || km === null} missing={[!v.vehicleId && 'xe']} onClick={() => go(() => addTrip(pid, { vehicleId: v.vehicleId, purpose: v.purpose, ...(v.routeId ? { routeId: v.routeId } : {}), ...(v.stops.trim() ? { stops: v.stops.trim() } : {}), ...(v.driverName.trim() ? { driverName: v.driverName.trim() } : {}), odometerStart: Number(v.odometerStart), odometerEnd: Number(v.odometerEnd) }), () => setV({ ...init, vehicleId: v.vehicleId, odometerStart: v.odometerEnd }))}>Ghi chuyến</GuardButton>
        {err && <span className="text-destructive">{err}</span>}
      </div>
    </div>
  );
}

/** Đổ nhiên liệu: tính tiêu hao từ lần đầy bình trước đến lần đầy bình này */
export function FuelForm({ pid, vehicles }: { pid: string; vehicles: FleetVehicle[] }) {
  const init = { vehicleId: vehicles.find((x) => x.isActive)?.id ?? '', odometer: '', liters: '', amount: '', station: '', receiptNo: '' };
  const [v, setV] = useState(init);
  const [full, setFull] = useState(true);
  const [msg, setMsg] = useState<string>();
  const { err, busy, go } = useRun();
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-6">
        <label className="text-xs sm:col-span-2">Xe<select className={ui.input} value={v.vehicleId} onChange={(e) => setV({ ...v, vehicleId: e.target.value })}>{vehicles.filter((x) => x.isActive).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select></label>
        <label className="text-xs">Công tơ lúc đổ<input className={ui.input} inputMode="numeric" value={v.odometer} onChange={(e) => setV({ ...v, odometer: int(e.target.value) })} /></label>
        <label className="text-xs">Số lít<input className={ui.input} inputMode="decimal" value={v.liters} onChange={(e) => setV({ ...v, liters: dec(e.target.value) })} /></label>
        <label className="text-xs">Số tiền (đồng)<input className={ui.input} inputMode="numeric" value={v.amount} onChange={(e) => setV({ ...v, amount: int(e.target.value) })} /></label>
        <label className="text-xs">Số hoá đơn<input className={ui.input} value={v.receiptNo} onChange={(e) => setV({ ...v, receiptNo: e.target.value })} /></label>
        <label className="text-xs sm:col-span-3">Cây xăng<input className={ui.input} value={v.station} onChange={(e) => setV({ ...v, station: e.target.value })} /></label>
        <label className="flex items-center gap-1 text-xs sm:col-span-3"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />Đổ đầy bình (để tính tiêu hao)</label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <GuardButton
          className={ui.primary}
          disabled={busy || !v.odometer || !v.liters} missing={[!v.vehicleId && 'xe', !v.amount && 'số tiền']}
          onClick={() => {
            setMsg(undefined);
            go(() => addFuel(pid, { vehicleId: v.vehicleId, odometer: Number(v.odometer), liters: v.liters, amount: v.amount, fullTank: full, ...(v.station.trim() ? { station: v.station.trim() } : {}), ...(v.receiptNo.trim() ? { receiptNo: v.receiptNo.trim() } : {}) }), () => { setV({ ...init, vehicleId: v.vehicleId }); setMsg('Đã ghi. Xem tiêu hao ở bảng trên.'); });
          }}
        >
          Ghi đổ nhiên liệu
        </GuardButton>
        {msg && <span className="text-muted-foreground">{msg}</span>}
        {err && <span className="text-destructive">{err}</span>}
      </div>
    </div>
  );
}

/** Huỷ dòng nhật ký xe ghi sai (quản lý, lý do từ 10 ký tự); nhật ký không sửa, không xoá */
export function VoidButton({ kind, id, subject }: { kind: 'trip' | 'fuel'; id: string; subject: string }) {
  const ask = useConfirm();
  const { err, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        className="text-xs text-destructive underline-offset-2 hover:underline"
        disabled={busy}
        onClick={async () => {
          const ok = await ask({ action: 'fleet.void', subject, details: [kind === 'trip' ? 'Chỉ huỷ được chuyến gần nhất của xe. Huỷ rồi ghi lại chuyến đúng.' : 'Dòng đổ nhiên liệu không tính vào tiêu hao nữa. Huỷ rồi ghi lại dòng đúng.'], confirmLabel: 'Huỷ dòng' });
          if (ok?.reason) go(() => (kind === 'trip' ? voidTrip(id, ok.reason!) : voidFuel(id, ok.reason!)));
        }}
      >
        Huỷ
      </button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
