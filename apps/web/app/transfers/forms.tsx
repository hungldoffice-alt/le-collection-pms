'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addVehicle, assignTransfer, createTransfer, setTransferStatus } from './actions';
import { TimeInput } from '@/components/pms/time-input';

export type Vehicle = { id: string; code: string; name: string; plate: string | null; seats: number; luggage: number; isActive: boolean; trackOdometer?: boolean; fuelBaselineL100?: string | null };
export type Driver = { id: string; code: string; fullName: string; department: string };

function useRun() {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, after?: () => void) => start(async () => { const r = await fn(); setErr(r.error); if (!r.error) after?.(); });
  return { err, busy, go };
}

/** Lập chuyến đón / tiễn */
export function NewTransferForm({ pid, today, vehicles, drivers, canComp }: { pid: string; today: string; vehicles: Vehicle[]; drivers: Driver[]; canComp: boolean }) {
  const init = { reservationCode: '', guestName: '', direction: 'PICKUP', location: 'AIRPORT', place: '', flightNumber: '', date: today, time: '', durationMin: '90', passengerCount: '2', luggageCount: '2', price: '', vehicleId: '', driverId: '', note: '', compReason: '' };
  const [v, setV] = useState(init);
  const [comp, setComp] = useState(false);
  const { err, busy, go } = useRun();
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  const submit = () => go(() => createTransfer(pid, {
    direction: v.direction, location: v.location, scheduledAt: `${v.date}T${v.time}:00+07:00`, durationMin: Number(v.durationMin || 90),
    passengerCount: Number(v.passengerCount || 1), luggageCount: Number(v.luggageCount || 0),
    ...(v.reservationCode ? { reservationCode: v.reservationCode.trim() } : {}), ...(v.guestName ? { guestName: v.guestName } : {}),
    ...(v.place ? { place: v.place } : {}), ...(v.flightNumber ? { flightNumber: v.flightNumber } : {}), ...(v.price ? { price: v.price.replace(/\D/g, '') } : {}),
    ...(v.vehicleId ? { vehicleId: v.vehicleId, ...(v.driverId ? { driverId: v.driverId } : {}) } : {}), ...(v.note ? { note: v.note } : {}),
    ...(comp ? { complimentary: true, compReason: v.compReason } : {}),
  }), () => { setV(init); setComp(false); });
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-4">
        <label className="text-xs">Mã đặt phòng<input className={ui.input} placeholder="Để trống nếu khách lẻ" {...bind('reservationCode')} /></label>
        <label className="text-xs">Tên khách (khách lẻ)<input className={ui.input} {...bind('guestName')} /></label>
        <label className="text-xs">Loại<select className={ui.input} {...bind('direction')}><option value="PICKUP">Đón</option><option value="DROPOFF">Tiễn</option></select></label>
        <label className="text-xs">Nơi<select className={ui.input} {...bind('location')}><option value="AIRPORT">Sân bay</option><option value="PIER">Bến tàu</option><option value="OTHER">Khác</option></select></label>
        <label className="text-xs">Tên sân bay / bến<input className={ui.input} placeholder="Sân bay Phú Quốc" {...bind('place')} /></label>
        <label className="text-xs">Chuyến bay / tàu<input className={ui.input} placeholder="VN1825" {...bind('flightNumber')} /></label>
        <label className="text-xs">Ngày<DateInput className={ui.input} {...bind('date')} /></label>
        <label className="text-xs">Giờ xe chạy<TimeInput className={ui.input} {...bind('time')} /></label>
        <label className="text-xs">Xe bận (phút, cả đi lẫn về)<input className={ui.input} inputMode="numeric" {...bind('durationMin')} /></label>
        <label className="text-xs">Số khách<input className={ui.input} inputMode="numeric" {...bind('passengerCount')} /></label>
        <label className="text-xs">Số kiện hành lý<input className={ui.input} inputMode="numeric" {...bind('luggageCount')} /></label>
        <label className="text-xs">Giá (VND, gồm phí, VAT)<input className={ui.input} inputMode="numeric" placeholder="0 nếu miễn phí" {...bind('price')} /></label>
        <label className="text-xs">Xe (xếp luôn nếu biết)<select className={ui.input} {...bind('vehicleId')}><option value="">Chưa xếp</option>{vehicles.filter((x) => x.isActive).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name} ({x.seats} chỗ)</option>)}</select></label>
        <label className="text-xs">Tài xế<select className={ui.input} {...bind('driverId')}><option value="">Chưa chọn</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}</select></label>
        <label className="text-xs sm:col-span-2">Ghi chú<input className={ui.input} {...bind('note')} /></label>
      </div>
      {canComp && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1"><input type="checkbox" checked={comp} onChange={(e) => setComp(e.target.checked)} />Miễn phí ngoài gói</label>
          {comp && <input className={cn(ui.input, 'w-72')} placeholder="Lý do miễn phí" aria-label="Lý do miễn phí" {...bind('compReason')} />}
        </div>
      )}
      <p className="text-xs text-muted-foreground">Gói giá của đặt phòng có đưa đón thì hệ thống tự ghi miễn phí. Chuyến có phí được ghi vào folio khi bấm Hoàn tất.</p>
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy || !v.time} missing={[!v.date && 'ngày']} onClick={submit}>Lập chuyến</GuardButton>
        {err && <span className="text-destructive">{err}</span>}
      </div>
    </div>
  );
}

/** Xếp xe, tài xế; hoàn tất (Phase 114: xe có ghi công tơ thì nhập công tơ đầu / cuối chuyến); huỷ; khách không đến */
export function TransferActions({ id, status, vehicleId, driverId, vehicles, drivers, lastOdometer }: { id: string; status: string; vehicleId: string | null; driverId: string | null; vehicles: Vehicle[]; drivers: Driver[]; lastOdometer?: number | null }) {
  const [veh, setVeh] = useState(vehicleId ?? '');
  const [drv, setDrv] = useState(driverId ?? '');
  const [reason, setReason] = useState('');
  const [odo, setOdo] = useState({ start: lastOdometer != null ? String(lastOdometer) : '', end: '' });
  const { err, busy, go } = useRun();
  if (status !== 'REQUESTED' && status !== 'ASSIGNED') return null;
  const assigned = vehicles.find((x) => x.id === vehicleId);
  const needOdo = status === 'ASSIGNED' && assigned?.trackOdometer !== false;
  const odoOk = !needOdo || (/^\d+$/.test(odo.start) && /^\d+$/.test(odo.end) && Number(odo.end) > Number(odo.start));
  const km = odoOk && needOdo ? Number(odo.end) - Number(odo.start) : null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <select className={cn(ui.input, 'w-44')} value={veh} onChange={(e) => setVeh(e.target.value)} aria-label="Xe"><option value="">Chọn xe</option>{vehicles.filter((x) => x.isActive).map((x) => <option key={x.id} value={x.id}>{x.code} ({x.seats} chỗ)</option>)}</select>
      <select className={cn(ui.input, 'w-44')} value={drv} onChange={(e) => setDrv(e.target.value)} aria-label="Tài xế"><option value="">Tài xế</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}</select>
      <GuardButton className={ui.small} disabled={busy} missing={[!veh && 'xe']} onClick={() => go(() => assignTransfer(id, { vehicleId: veh, ...(drv ? { driverId: drv } : {}) }))}>Xếp xe</GuardButton>
      {needOdo && (
        <>
          <label className="flex items-center gap-1">Công tơ đầu<input className={cn(ui.input, 'w-24')} inputMode="numeric" value={odo.start} onChange={(e) => setOdo({ ...odo, start: e.target.value.replace(/\D/g, '') })} /></label>
          <label className="flex items-center gap-1">cuối<input className={cn(ui.input, 'w-24')} inputMode="numeric" value={odo.end} onChange={(e) => setOdo({ ...odo, end: e.target.value.replace(/\D/g, '') })} /></label>
          {km !== null && <span className="text-muted-foreground">{km} km</span>}
        </>
      )}
      {status === 'ASSIGNED' && <button className={ui.small} disabled={busy || !odoOk} onClick={() => go(() => setTransferStatus(id, 'DONE', undefined, needOdo ? { odometerStart: Number(odo.start), odometerEnd: Number(odo.end) } : undefined))}>Hoàn tất</button>}
      <input className={cn(ui.input, 'w-40')} placeholder="Lý do huỷ / vắng" aria-label="Lý do huỷ / vắng" value={reason} onChange={(e) => setReason(e.target.value)} />
      <GuardButton className={ui.small} disabled={busy} missing={[!reason.trim() && 'lý do']} onClick={() => go(() => setTransferStatus(id, 'CANCELLED', reason))}>Huỷ</GuardButton>
      <GuardButton className={ui.small} disabled={busy} missing={[!reason.trim() && 'lý do']} onClick={() => go(() => setTransferStatus(id, 'NO_SHOW', reason))}>Khách không đến</GuardButton>
      {err && <span className="text-destructive">{err}</span>}
    </div>
  );
}

export function VehicleForm({ pid }: { pid: string }) {
  const init = { code: '', name: '', plate: '', seats: '7', luggage: '0', baseline: '' };
  const [track, setTrack] = useState(true);
  const [v, setV] = useState(init);
  const { err, busy, go } = useRun();
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value }) });
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <input className={cn(ui.input, 'w-28')} placeholder="Mã, vd XE-01" aria-label="Mã xe" {...bind('code')} />
      <input className={cn(ui.input, 'w-48')} placeholder="Tên xe" aria-label="Tên xe" {...bind('name')} />
      <input className={cn(ui.input, 'w-32')} placeholder="Biển số" aria-label="Biển số" {...bind('plate')} />
      <label className="text-xs">Số chỗ<input className={cn(ui.input, 'w-20')} inputMode="numeric" {...bind('seats')} /></label>
      <label className="text-xs">Hành lý tối đa (0 = không giới hạn)<input className={cn(ui.input, 'w-20')} inputMode="numeric" {...bind('luggage')} /></label>
      <label className="text-xs">Định mức lít / 100 km<input className={cn(ui.input, 'w-20')} inputMode="decimal" placeholder="8.5" {...bind('baseline')} /></label>
      <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} />Ghi công tơ mét mỗi chuyến</label>
      <button className={ui.small} disabled={busy} onClick={() => go(() => addVehicle(pid, { code: v.code.toUpperCase(), name: v.name, ...(v.plate ? { plate: v.plate } : {}), seats: Number(v.seats), luggage: Number(v.luggage || 0), trackOdometer: track, ...(v.baseline ? { fuelBaselineL100: v.baseline } : {}) }), () => { setV(init); setTrack(true); })}>Thêm xe</button>
      {err && <span className="text-destructive">{err}</span>}
    </div>
  );
}
