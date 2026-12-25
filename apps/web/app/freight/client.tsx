'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRef, useState, useTransition } from 'react';
import {
  ALLOCATION_LABEL, ALLOCATION_METHODS, CLAIM_SETTLE_KINDS, CLAIM_SETTLE_LABEL, defaultLiable, FREIGHT_HUB_LABEL, FREIGHT_HUBS, FREIGHT_MODE_LABEL, FREIGHT_MODES, fmtDateTime,
  LIABLE_LABEL, LIABLE_PARTIES, PACKAGING_KIND_LABEL, PACKAGING_KINDS, type LiableParty,
} from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { Money } from '@/components/pms/layout';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import {
  addOrder, arriveShipment, cancelShipment, createPackagingType, createShipment, departShipment, losePackaging, receivePackaging, removeLine, returnPackaging, reviseEta, settleClaim,
  settlePackagingReturn, togglePackagingType, unloadShipment, updateLine, updateShipment,
} from './actions';
import type { ClaimRow, PackagingBoard, ShipmentLine, ShipmentView, SupplierLite } from './types';
import { TimeInput } from '@/components/pms/time-input';

type Res = { error?: string; data?: unknown };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string | ((d: unknown) => string), after?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.error ? { err: r.error } : { ok: typeof ok === 'function' ? ok(r.data) : ok });
    if (!r.error) after?.();
  });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}
const digits = (v: string) => v.replace(/[^\d]/g, '');
const money = (v: string) => (v ? Number(v).toLocaleString('vi-VN') : '0');
/** Ngày (DateInput) + giờ (giờ Việt Nam) thành mốc thời gian */
const at = (d: string, t: string) => (d ? new Date(`${d}T${t || '14:00'}:00+07:00`).toISOString() : null);
const vnParts = (iso: string | null) => {
  if (!iso) return { d: '', t: '' };
  const x = new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString();
  return { d: x.slice(0, 10), t: x.slice(11, 16) };
};

function CarrierSelect({ carriers, value, onChange }: { carriers: SupplierLite[]; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">Nhà xe, hãng tàu
      <select className={cn(ui.input, 'mt-1 block w-full')} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Chọn sau</option>
        {carriers.filter((c) => c.isActive || c.id === value).map((c) => <option key={c.id} value={c.id}>{c.code}: {c.name}</option>)}
      </select>
    </label>
  );
}

/* ---------------- Phase 173: lô hàng ghép ---------------- */

export function CreateShipment({ pid, carriers, today }: { pid: string; carriers: SupplierLite[]; today: string }) {
  const { busy, go, node } = useRun();
  const [f, setF] = useState({ originHub: 'HCM', mode: 'CARGO_SHIP', carrierId: '', allocationMethod: 'WEIGHT', plannedDeparture: '', vesselRef: '', note: '' });
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  return (
    <form className="space-y-2 text-sm" onSubmit={(e) => {
      e.preventDefault();
      go(() => createShipment({ propertyId: pid, originHub: f.originHub, mode: f.mode, allocationMethod: f.allocationMethod, carrierId: f.carrierId || null, plannedDeparture: f.plannedDeparture || null, vesselRef: f.vesselRef.trim() || null, note: f.note.trim() || null }), (d) => `Đã tạo lô ${(d as { code?: string })?.code ?? ''}`, () => setF({ ...f, vesselRef: '', note: '' }));
    }}>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block">Gom hàng tại
          <select className={cn(ui.input, 'mt-1 block w-full')} value={f.originHub} onChange={(e) => set('originHub', e.target.value)}>{FREIGHT_HUBS.map((h) => <option key={h} value={h}>{FREIGHT_HUB_LABEL[h]}</option>)}</select>
        </label>
        <label className="block">Phương tiện
          <select className={cn(ui.input, 'mt-1 block w-full')} value={f.mode} onChange={(e) => set('mode', e.target.value)}>{FREIGHT_MODES.map((m) => <option key={m} value={m}>{FREIGHT_MODE_LABEL[m]}</option>)}</select>
        </label>
        <CarrierSelect carriers={carriers} value={f.carrierId} onChange={(v) => set('carrierId', v)} />
        <label className="block">Chia cước
          <select className={cn(ui.input, 'mt-1 block w-full')} value={f.allocationMethod} onChange={(e) => set('allocationMethod', e.target.value)}>{ALLOCATION_METHODS.map((m) => <option key={m} value={m}>{ALLOCATION_LABEL[m]}</option>)}</select>
        </label>
        <label className="block">Ngày dự kiến tàu chạy<div className="mt-1 w-36"><DateInput className={ui.input} value={f.plannedDeparture} min={today} onChange={(e) => set('plannedDeparture', e.target.value)} /></div></label>
        <label className="block">Tên tàu, biển số xe<input className={cn(ui.input, 'mt-1 block w-full')} value={f.vesselRef} maxLength={80} onChange={(e) => set('vesselRef', e.target.value)} /></label>
      </div>
      <label className="block">Ghi chú<input className={cn(ui.input, 'mt-1 block w-full')} value={f.note} maxLength={500} onChange={(e) => set('note', e.target.value)} /></label>
      <button className={ui.primary} disabled={busy}>Tạo lô hàng</button>
      {node}
    </form>
  );
}

export function ShipmentEditor({ s, carriers }: { s: ShipmentView; carriers: SupplierLite[] }) {
  const { busy, go, node } = useRun();
  const eta = vnParts(s.etaAt);
  const [f, setF] = useState({
    carrierId: s.carrierId ?? '', vesselRef: s.vesselRef ?? '', allocationMethod: s.allocationMethod, plannedDeparture: s.plannedDeparture ?? '', etaDate: eta.d, etaTime: eta.t,
    freightFee: s.freightFee === '0' ? '' : s.freightFee, portFee: s.portFee === '0' ? '' : s.portFee, otherFee: s.otherFee === '0' ? '' : s.otherFee, feeVat: s.feeVat === '0' ? '' : s.feeVat,
    feeInvoiceSerial: s.feeInvoiceSerial ?? '', feeInvoiceNo: s.feeInvoiceNo ?? '', feeInvoiceDate: s.feeInvoiceDate ?? '', note: s.note ?? '',
  });
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const fees = ['freightFee', 'portFee', 'otherFee'].reduce((a, k) => a + Number(f[k as keyof typeof f] || 0), 0);
  return (
    <form className="space-y-2 text-sm" onSubmit={(e) => {
      e.preventDefault();
      go(() => updateShipment(s.id, {
        carrierId: f.carrierId || null, vesselRef: f.vesselRef.trim() || null, allocationMethod: f.allocationMethod, plannedDeparture: f.plannedDeparture || null, etaAt: at(f.etaDate, f.etaTime),
        freightFee: f.freightFee || '0', portFee: f.portFee || '0', otherFee: f.otherFee || '0', feeVat: f.feeVat || '0',
        feeInvoiceSerial: f.feeInvoiceSerial.trim() || null, feeInvoiceNo: f.feeInvoiceNo.trim() || null, feeInvoiceDate: f.feeInvoiceDate || null, note: f.note.trim() || null,
      }), 'Đã lưu lô hàng');
    }}>
      <div className="grid gap-2 sm:grid-cols-3">
        <CarrierSelect carriers={carriers} value={f.carrierId} onChange={(v) => set('carrierId', v)} />
        <label className="block">Tên tàu, biển số xe<input className={cn(ui.input, 'mt-1 block w-full')} value={f.vesselRef} maxLength={80} onChange={(e) => set('vesselRef', e.target.value)} /></label>
        <label className="block">Chia cước
          <select className={cn(ui.input, 'mt-1 block w-full')} value={f.allocationMethod} onChange={(e) => set('allocationMethod', e.target.value)}>{ALLOCATION_METHODS.map((m) => <option key={m} value={m}>{ALLOCATION_LABEL[m]}</option>)}</select>
        </label>
        <label className="block">Ngày dự kiến tàu chạy<div className="mt-1 w-36"><DateInput className={ui.input} value={f.plannedDeparture} onChange={(e) => set('plannedDeparture', e.target.value)} /></div></label>
        <div className="block">
          <span className="block">Giờ đến dự kiến (để trống: tính theo số ngày đi đường)</span>
          <div className="mt-1 flex gap-2"><div className="w-36"><DateInput aria-label="Ngày đến dự kiến" className={ui.input} value={f.etaDate} onChange={(e) => set('etaDate', e.target.value)} /></div><TimeInput aria-label="Giờ đến" className={cn(ui.input, 'w-32')} value={f.etaTime} onChange={(e) => set('etaTime', e.target.value)} /></div>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <label className="block">Cước vận chuyển<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-full text-right')} value={f.freightFee} onChange={(e) => set('freightFee', digits(e.target.value))} /></label>
        <label className="block">Phí cảng, bốc xếp<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-full text-right')} value={f.portFee} onChange={(e) => set('portFee', digits(e.target.value))} /></label>
        <label className="block">Phí khác<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-full text-right')} value={f.otherFee} onChange={(e) => set('otherFee', digits(e.target.value))} /></label>
        <label className="block">Thuế GTGT trên cước<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-full text-right')} value={f.feeVat} onChange={(e) => set('feeVat', digits(e.target.value))} /></label>
      </div>
      {Number(f.feeVat || 0) > 0 && (
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">Ký hiệu hoá đơn cước<input className={cn(ui.input, 'mt-1 block w-full')} value={f.feeInvoiceSerial} maxLength={20} onChange={(e) => set('feeInvoiceSerial', e.target.value.toUpperCase())} /></label>
          <label className="block">Số hoá đơn<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-full')} value={f.feeInvoiceNo} maxLength={12} onChange={(e) => set('feeInvoiceNo', digits(e.target.value))} /></label>
          <label className="block">Ngày hoá đơn<div className="mt-1 w-36"><DateInput className={ui.input} value={f.feeInvoiceDate} onChange={(e) => set('feeInvoiceDate', e.target.value)} /></div></label>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Tổng cước và phí chia vào giá nhập: {money(String(fees))} ₫. Thuế GTGT trên cước ghi TK 1331 khi tàu chạy, hoá đơn cước vào sổ hoá đơn đầu vào.</p>
      <label className="block">Ghi chú<input className={cn(ui.input, 'mt-1 block w-full')} value={f.note} maxLength={500} onChange={(e) => set('note', e.target.value)} /></label>
      <button className={ui.primary} disabled={busy}>Lưu</button>
      {node}
    </form>
  );
}

export function LineEditor({ line, method }: { line: ShipmentLine; method: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [qty, setQty] = useState(line.loadedQty);
  const [kg, setKg] = useState(line.weightKg ?? '');
  const [pk, setPk] = useState(line.packages === null ? '' : String(line.packages));
  const dirty = qty !== line.loadedQty || kg !== (line.weightKg ?? '') || pk !== (line.packages === null ? '' : String(line.packages));
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input aria-label={`Số xếp ${line.itemCode}`} inputMode="decimal" className={cn(ui.input, 'w-20 text-right')} value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))} />
      <input aria-label={`Khối lượng ${line.itemCode}`} inputMode="decimal" placeholder="kg" className={cn(ui.input, 'w-20 text-right', method === 'WEIGHT' && !kg && 'border-warning')} value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.]/g, ''))} />
      <input aria-label={`Số kiện ${line.itemCode}`} inputMode="numeric" placeholder="kiện" className={cn(ui.input, 'w-16 text-right')} value={pk} onChange={(e) => setPk(digits(e.target.value))} />
      <GuardButton type="button" className={ui.small} disabled={busy} blocked={(!dirty && 'Chưa có thay đổi nào để lưu.')} onClick={() => go(() => updateLine(line.id, { loadedQty: qty, weightKg: kg || null, packages: pk === '' ? null : Number(pk) }), 'Đã lưu')}>Lưu</GuardButton>
      <button type="button" className={ui.ghost} disabled={busy} onClick={async () => {
        if (!(await ask({ action: 'pc.freight_line_remove', subject: `${line.itemCode} ${line.itemName} (đơn ${line.orderNo})`, details: ['Dòng đơn mua trở lại chờ gom lô khác.'] }))) return;
        go(() => removeLine(line.id), 'Đã bỏ dòng');
      }}>Bỏ</button>
      {node}
    </span>
  );
}

export function AddOrderButton({ shipmentId, orderId, label }: { shipmentId: string; orderId: string; label: string }) {
  const { busy, go, node } = useRun();
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" className={ui.small} disabled={busy} onClick={() => go(() => addOrder(shipmentId, orderId), `Đã xếp ${label}`)}>Xếp lên lô</button>
      {node}
    </span>
  );
}

export function DepartForm({ s, today }: { s: ShipmentView; today: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [day, setDay] = useState(today);
  const goods = s.lines.reduce((a, l) => a + Number(l.goodsValue), 0);
  const fees = Number(s.freightFee) + Number(s.portFee) + Number(s.otherFee);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Ngày tàu chạy<div className="mt-1 w-36"><DateInput className={ui.input} value={day} max={today} onChange={(e) => setDay(e.target.value)} /></div></label>
        <button className={ui.primary} disabled={busy || !s.lines.length || !s.carrierId} onClick={async () => {
          const ok = await ask({
            action: 'pc.freight_depart', subject: `Lô ${s.code}: ${new Set(s.lines.map((l) => l.orderId)).size} đơn, ${s.lines.length} dòng`,
            details: [`Ghi Nợ TK 151 hàng đi đường ${money(String(goods + fees))} ₫ (hàng ${money(String(goods))} ₫, cước và phí ${money(String(fees))} ₫).`, 'Ghi Có TK 331 từng nhà cung cấp theo đơn giá đơn mua và nhà xe theo cước.', 'Sau khi chạy không sửa được lô; giờ đến dời được và cần lý do.'],
            reversible: false,
          });
          if (!ok) return;
          go(() => departShipment(s.id, { departedOn: day }), 'Đã ghi tàu chạy');
        }}>Xác nhận tàu đã chạy</button>
      </div>
      {!s.carrierId && <p className="text-xs text-warning">Chọn nhà xe, hãng tàu trước khi cho tàu chạy.</p>}
      {node}
    </div>
  );
}

export function CancelShipment({ id, code }: { id: string; code: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col gap-1">
      <button className={ui.danger} disabled={busy} onClick={async () => {
        const r = await ask({ action: 'pc.freight_cancel', subject: `Huỷ lô ${code}` });
        if (!r?.reason) return;
        go(() => cancelShipment(id, r.reason!), 'Đã huỷ lô');
      }}>Huỷ lô</button>
      {node}
    </span>
  );
}

/* ---------------- Phase 174: giờ đến, cập cảng ---------------- */

export function EtaForm({ s }: { s: ShipmentView }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const cur = vnParts(s.eta);
  const [d, setD] = useState(cur.d);
  const [t, setT] = useState(cur.t || '14:00');
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <div className="block"><span className="block">Giờ đến mới</span><div className="mt-1 flex gap-2"><div className="w-36"><DateInput aria-label="Ngày đến mới" className={ui.input} value={d} onChange={(e) => setD(e.target.value)} /></div><TimeInput aria-label="Giờ đến mới" className={cn(ui.input, 'w-32')} value={t} onChange={(e) => setT(e.target.value)} /></div></div>
      <button className={ui.ghost} disabled={busy || !d} onClick={async () => {
        const r = await ask({ action: 'pc.freight_eta', subject: `Lô ${s.code}: giờ đến ${d ? fmtDateTime(at(d, t)!) : ''}`, details: ['Ghi lý do (biển động, tàu nghỉ, chờ cảng). Báo trễ tính lại từ giờ mới.'] });
        if (!r?.reason) return;
        go(() => reviseEta(s.id, at(d, t)!, r.reason!), 'Đã dời giờ đến');
      }}>Dời giờ đến</button>
      {node}
    </div>
  );
}

export function ArriveButton({ id, code }: { id: string; code: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col gap-1">
      <button className={ui.primary} disabled={busy} onClick={async () => {
        if (!(await ask({ action: 'pc.freight_arrive', subject: `Lô ${code} đã cập cảng đảo` }))) return;
        go(() => arriveShipment(id), 'Đã ghi cập cảng');
      }}>Báo cập cảng</button>
      {node}
    </span>
  );
}

/* ---------------- Phase 175: dỡ hàng ---------------- */

type UnloadRow = { good: string; short: string; damaged: string; shortLiable: LiableParty; damagedLiable: LiableParty; note: string; photoIds: string[]; lotNo: string; expiryDate: string };

function PhotoButton({ pid, onDone }: { pid: string; onDone: (id: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const send = async (file: File) => {
    setBusy(true);
    const fd = new FormData();
    fd.append('file', file);
    const r = await fetch(`/freight/photo?property=${encodeURIComponent(pid)}`, { method: 'POST', body: fd });
    setBusy(false);
    const body = await r.json().catch(() => ({}));
    if (!r.ok || !body?.photoId) setErr(body?.message ?? 'Không tải được ảnh');
    else { setErr(''); onDone(body.photoId); }
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = ''; }} />
      <button type="button" className={ui.small} disabled={busy} onClick={() => ref.current?.click()}>{busy ? 'Đang tải' : 'Chụp ảnh'}</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

export function UnloadForm({ s, pid, today }: { s: ShipmentView; pid: string; today: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const lines = s.lines.filter((l) => l.propertyId === pid && !l.unloadedAt);
  const [rows, setRows] = useState<Record<string, UnloadRow>>(() => Object.fromEntries(lines.map((l) => [l.id, { good: l.loadedQty, short: '0', damaged: '0', shortLiable: defaultLiable('SHORT_SHIPPED'), damagedLiable: defaultLiable('TRANSIT_DAMAGED'), note: '', photoIds: [], lotNo: '', expiryDate: '' }])));
  const orders = [...new Map(lines.map((l) => [l.orderId, l])).values()];
  const [inv, setInv] = useState<Record<string, { serial: string; no: string; date: string; rate: string; vat: string }>>({});
  const [docDate, setDocDate] = useState(today);
  if (!lines.length) return <p className="text-sm text-muted-foreground">Hàng của cơ sở này trên lô đã dỡ xong.</p>;
  const set = (id: string, patch: Partial<UnloadRow>) => setRows({ ...rows, [id]: { ...rows[id], ...patch } });
  const sum = (r: UnloadRow) => Number(r.good || 0) + Number(r.short || 0) + Number(r.damaged || 0);
  const bad = lines.filter((l) => {
    const r = rows[l.id];
    const v = Number(r.short || 0) + Number(r.damaged || 0) > 0;
    return Math.abs(sum(r) - Number(l.loadedQty)) > 1e-9 || (v && r.note.trim().length < 5) || (Number(r.damaged || 0) > 0 && !r.photoIds.length);
  });
  const variance = lines.filter((l) => Number(rows[l.id].short || 0) + Number(rows[l.id].damaged || 0) > 0).length;
  return (
    <div className="space-y-3 text-sm">
      <div className="overflow-x-auto">
        <table className="w-full [&_td]:px-2 [&_th]:px-2">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Hàng</th><th className="text-right">Xếp</th><th className="text-right">Đủ</th><th className="text-right">Thiếu</th><th className="text-right">Hỏng, ướt</th><th>Bên chịu, mô tả, ảnh</th></tr></thead>
          <tbody>
            {lines.map((l) => {
              const r = rows[l.id];
              const v = Number(r.short || 0) + Number(r.damaged || 0) > 0;
              const off = Math.abs(sum(r) - Number(l.loadedQty)) > 1e-9;
              return (
                <tr key={l.id} className={cn('border-t border-border align-top', off && 'bg-destructive/5')}>
                  <td className="py-1.5"><div className="font-medium">{l.itemCode} {l.itemName}</div><div className="text-xs text-muted-foreground">Đơn {l.orderNo}, {l.supplier}</div></td>
                  <td className="text-right tabular-nums">{l.loadedQty} {l.unit}</td>
                  {(['good', 'short', 'damaged'] as const).map((k) => <td key={k} className="text-right"><input aria-label={`${k === 'good' ? 'Đủ' : k === 'short' ? 'Thiếu' : 'Hỏng'} ${l.itemCode}`} inputMode="decimal" className={cn(ui.input, 'w-20 text-right')} value={r[k]} onChange={(e) => set(l.id, { [k]: e.target.value.replace(/[^\d.]/g, '') })} /></td>)}
                  <td className="min-w-[16rem] space-y-1">
                    {v ? (
                      <>
                        <div className="flex flex-wrap gap-2">
                          {Number(r.short || 0) > 0 && <label className="text-xs">Thiếu do <select className={cn(ui.input, 'ml-1')} value={r.shortLiable} onChange={(e) => set(l.id, { shortLiable: e.target.value as LiableParty })}>{LIABLE_PARTIES.map((p) => <option key={p} value={p}>{LIABLE_LABEL[p]}</option>)}</select></label>}
                          {Number(r.damaged || 0) > 0 && <label className="text-xs">Hỏng do <select className={cn(ui.input, 'ml-1')} value={r.damagedLiable} onChange={(e) => set(l.id, { damagedLiable: e.target.value as LiableParty })}>{LIABLE_PARTIES.map((p) => <option key={p} value={p}>{LIABLE_LABEL[p]}</option>)}</select></label>}
                        </div>
                        <input aria-label={`Mô tả ${l.itemCode}`} placeholder="Mô tả: thiếu mấy kiện, hỏng thế nào, niêm phong" className={cn(ui.input, 'w-full', r.note.trim().length < 5 && 'border-warning')} value={r.note} maxLength={500} onChange={(e) => set(l.id, { note: e.target.value })} />
                        <div className="flex flex-wrap items-center gap-2"><PhotoButton pid={pid} onDone={(id) => set(l.id, { photoIds: [...r.photoIds, id] })} /><span className={cn('text-xs', Number(r.damaged || 0) > 0 && !r.photoIds.length ? 'text-warning' : 'text-muted-foreground')}>{r.photoIds.length} ảnh{Number(r.damaged || 0) > 0 && !r.photoIds.length ? ': hàng hỏng cần ảnh' : ''}</span></div>
                      </>
                    ) : <span className="text-xs text-muted-foreground">Đủ hàng</span>}
                    <div className="flex flex-wrap gap-2">
                      <input aria-label={`Số lô ${l.itemCode}`} placeholder="Số lô (nếu có)" className={cn(ui.input, 'w-32')} value={r.lotNo} maxLength={60} onChange={(e) => set(l.id, { lotNo: e.target.value })} />
                      <div className="w-36"><DateInput aria-label={`Hạn dùng ${l.itemCode}`} className={ui.input} value={r.expiryDate} min={today} onChange={(e) => set(l.id, { expiryDate: e.target.value })} /></div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="space-y-2">
        <p className="font-medium">Hoá đơn nhà cung cấp giao kèm hàng (nếu có)</p>
        {orders.map((o) => {
          const v = inv[o.orderId] ?? { serial: '', no: '', date: '', rate: '', vat: '' };
          const setV = (p: Partial<typeof v>) => setInv({ ...inv, [o.orderId]: { ...v, ...p } });
          return (
            <div key={o.orderId} className="flex flex-wrap items-end gap-2">
              <span className="w-40 text-xs">Đơn {o.orderNo}, {o.supplier}</span>
              <label className="block text-xs">Ký hiệu<input className={cn(ui.input, 'mt-1 block w-28')} value={v.serial} maxLength={20} onChange={(e) => setV({ serial: e.target.value.toUpperCase() })} /></label>
              <label className="block text-xs">Số<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-24')} value={v.no} maxLength={12} onChange={(e) => setV({ no: digits(e.target.value) })} /></label>
              <label className="block text-xs">Ngày<div className="mt-1 w-36"><DateInput className={ui.input} value={v.date} max={today} onChange={(e) => setV({ date: e.target.value })} /></div></label>
              <label className="block text-xs">Thuế suất
                <select className={cn(ui.input, 'mt-1 block')} value={v.rate} onChange={(e) => setV({ rate: e.target.value })}><option value="">Theo đơn</option><option value="0">0%</option><option value="500">5%</option><option value="800">8%</option><option value="1000">10%</option></select>
              </label>
              <label className="block text-xs">Tiền thuế<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-28 text-right')} value={v.vat} onChange={(e) => setV({ vat: digits(e.target.value) })} /></label>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Ngày dỡ hàng<div className="mt-1 w-36"><DateInput className={ui.input} value={docDate} max={today} onChange={(e) => setDocDate(e.target.value)} /></div></label>
        <button className={ui.primary} disabled={busy || bad.length > 0} onClick={async () => {
          const ok = await ask({
            action: 'pc.freight_unload', subject: `Dỡ ${lines.length} dòng hàng lô ${s.code}`,
            details: ['Phần đủ nhập kho theo đơn giá đơn mua cộng cước phân bổ (ghi Có TK 151).', variance ? `${variance} dòng thiếu / hỏng: lập phiếu đòi tiền Nợ TK 1388 cho bên phải chịu.` : 'Không có hàng thiếu, hỏng.', 'Mỗi dòng chỉ dỡ một lần, phiếu nhập không huỷ được.'],
            reversible: false,
          });
          if (!ok) return;
          const invoices = Object.entries(inv).filter(([, v]) => v.serial && v.no && v.date).map(([orderId, v]) => ({ orderId, invoiceSerial: v.serial, invoiceNo: v.no, invoiceDate: v.date, ...(v.rate ? { vatRateBp: Number(v.rate) } : {}), ...(v.vat ? { vat: v.vat } : {}) }));
          go(() => unloadShipment(s.id, {
            propertyId: pid, docDate,
            lines: lines.map((l) => {
              const r = rows[l.id];
              return { lineId: l.id, goodQty: r.good || '0', shortQty: r.short || '0', damagedQty: r.damaged || '0', shortLiable: r.shortLiable, damagedLiable: r.damagedLiable, note: r.note.trim() || undefined, photoIds: r.photoIds, lotNo: r.lotNo.trim() || undefined, expiryDate: r.expiryDate || undefined };
            }),
            invoices,
          }), (d) => {
            const x = d as { docs?: string[]; claims?: string[] };
            return `Đã nhập kho ${x.docs?.length ?? 0} phiếu${x.claims?.length ? `, lập phiếu đòi tiền ${x.claims.join(', ')}` : ''}`;
          });
        }}>Ghi kết quả dỡ hàng</button>
      </div>
      {bad.length > 0 && <p className="text-xs text-warning">Kiểm lại {bad.length} dòng: đủ + thiếu + hỏng phải bằng số xếp; hàng thiếu / hỏng cần mô tả; hàng hỏng cần ảnh.</p>}
      {node}
    </div>
  );
}

export function SettleClaimForm({ c }: { c: ClaimRow }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [kind, setKind] = useState<string>(c.partyType === 'SUPPLIER' ? 'OFFSET' : 'CASH');
  const [amount, setAmount] = useState(c.outstanding);
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className="block text-xs">Cách tất toán
        <select className={cn(ui.input, 'mt-1 block')} value={kind} onChange={(e) => setKind(e.target.value)}>{CLAIM_SETTLE_KINDS.map((k) => <option key={k} value={k}>{CLAIM_SETTLE_LABEL[k]}</option>)}</select>
      </label>
      <label className="block text-xs">Số tiền<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-32 text-right')} value={amount} onChange={(e) => setAmount(digits(e.target.value))} /></label>
      <GuardButton className={kind === 'WRITE_OFF' ? ui.danger : ui.small} disabled={busy} missing={[!amount && 'số tiền', Number(amount) <= 0 && 'số tiền']} onClick={async () => {
        const action = kind === 'WRITE_OFF' ? 'pc.freight_claim_writeoff' : 'pc.freight_claim_settle';
        const r = await ask({ action, subject: `${c.claimNo} – ${c.supplier}: ${CLAIM_SETTLE_LABEL[kind as keyof typeof CLAIM_SETTLE_LABEL]} ${money(amount)} ₫`, details: kind === 'OFFSET' ? ['Ghi Nợ TK 331, Có TK 1388: trừ vào số còn phải trả bên này.'] : kind === 'WRITE_OFF' ? ['Ghi Nợ TK 811 chi phí khác, Có TK 1388. Cần lý do ít nhất 10 ký tự.'] : ['Ghi Nợ TK 111 / 112, Có TK 1388.'], reversible: false });
        if (!r) return;
        go(() => settleClaim(c.id, { kind, amount, ...(r.reason ? { reason: r.reason } : {}) }), 'Đã ghi tất toán');
      }}>Ghi</GuardButton>
      {node}
    </div>
  );
}

/* ---------------- Phase 176: vỏ bao bì ký quỹ ---------------- */

export function PackagingTypeForm({ suppliers }: { suppliers: SupplierLite[] }) {
  const { busy, go, node } = useRun();
  const [f, setF] = useState({ code: '', name: '', kind: 'PALLET', supplierId: '', depositPerUnit: '' });
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  return (
    <form className="grid gap-2 text-sm sm:grid-cols-6" onSubmit={(e) => {
      e.preventDefault();
      go(() => createPackagingType({ ...f, code: f.code.trim().toUpperCase(), name: f.name.trim(), depositPerUnit: f.depositPerUnit || '0' }), 'Đã thêm loại vỏ', () => setF({ code: '', name: '', kind: f.kind, supplierId: f.supplierId, depositPerUnit: '' }));
    }}>
      <label className="block">Mã<input className={cn(ui.input, 'mt-1 block w-full')} value={f.code} maxLength={30} onChange={(e) => set('code', e.target.value.toUpperCase())} /></label>
      <label className="block sm:col-span-2">Tên<input className={cn(ui.input, 'mt-1 block w-full')} value={f.name} maxLength={120} onChange={(e) => set('name', e.target.value)} /></label>
      <label className="block">Loại
        <select className={cn(ui.input, 'mt-1 block w-full')} value={f.kind} onChange={(e) => set('kind', e.target.value)}>{PACKAGING_KINDS.map((k) => <option key={k} value={k}>{PACKAGING_KIND_LABEL[k]}</option>)}</select>
      </label>
      <label className="block">Nhà cung cấp
        <select className={cn(ui.input, 'mt-1 block w-full')} value={f.supplierId} onChange={(e) => set('supplierId', e.target.value)}><option value="">Chọn</option>{suppliers.filter((x) => x.isActive).map((x) => <option key={x.id} value={x.id}>{x.code}: {x.name}</option>)}</select>
      </label>
      <label className="block">Ký quỹ mỗi vỏ<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-full text-right')} value={f.depositPerUnit} onChange={(e) => set('depositPerUnit', digits(e.target.value))} /></label>
      <div className="sm:col-span-6"><GuardButton className={ui.primary} disabled={busy} missing={[!f.code && 'mã', !f.name && 'tên', !f.supplierId && 'nhà cung cấp']}>Thêm loại vỏ</GuardButton>{node}</div>
    </form>
  );
}

export function TogglePackagingType({ id, isActive }: { id: string; isActive: boolean }) {
  const { busy, go } = useRun();
  return <button className={ui.ghost} disabled={busy} onClick={() => go(() => togglePackagingType(id, !isActive), 'Đã lưu')}>{isActive ? 'Ngừng dùng' : 'Dùng lại'}</button>;
}

export function PackagingMoveForm({ pid, types, today, canLoss }: { pid: string; types: PackagingBoard['types']; today: string; canLoss: boolean }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const active = types.filter((t) => t.isActive || t.onHand > 0);
  const [mode, setMode] = useState<'receive' | 'return' | 'loss'>('receive');
  const [typeId, setTypeId] = useState(active[0]?.typeId ?? '');
  const [qty, setQty] = useState('');
  const [date, setDate] = useState(today);
  const [ref, setRef] = useState('');
  const [carrier, setCarrier] = useState('');
  const t = types.find((x) => x.typeId === typeId);
  if (!active.length) return <p className="text-sm text-muted-foreground">Chưa có loại vỏ nào. Thêm loại vỏ ở dưới.</p>;
  const n = Number(qty || 0);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-1" role="tablist">
        {([['receive', 'Nhận vỏ kèm hàng'], ['return', 'Gửi trả về nhà cung cấp'], ...(canLoss ? [['loss', 'Ghi mất vỏ']] : [])] as [typeof mode, string][]).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} className={cn(ui.small, mode === k && 'border-primary bg-primary/10')} onClick={() => setMode(k)}>{label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Loại vỏ
          <select className={cn(ui.input, 'mt-1 block')} value={typeId} onChange={(e) => setTypeId(e.target.value)}>{active.map((x) => <option key={x.typeId} value={x.typeId}>{x.code}: {x.name} (đang giữ {x.onHand})</option>)}</select>
        </label>
        <label className="block">Số vỏ<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-24 text-right')} value={qty} onChange={(e) => setQty(digits(e.target.value))} /></label>
        {mode !== 'loss' && <label className="block">{mode === 'receive' ? 'Ngày nhận' : 'Ngày gửi'}<div className="mt-1 w-36"><DateInput className={ui.input} value={date} max={today} onChange={(e) => setDate(e.target.value)} /></div></label>}
        {mode === 'receive' && <label className="block">Theo chứng từ<input className={cn(ui.input, 'mt-1 block w-40')} value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} placeholder="Số phiếu, số lô" /></label>}
        {mode === 'return' && <label className="block">Nhà xe chở về<input className={cn(ui.input, 'mt-1 block w-40')} value={carrier} maxLength={120} onChange={(e) => setCarrier(e.target.value)} /></label>}
        {mode === 'return' && <label className="block">Số vận đơn<input className={cn(ui.input, 'mt-1 block w-32')} value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} /></label>}
        <button className={mode === 'loss' ? ui.danger : ui.primary} disabled={busy || !typeId || n <= 0} onClick={async () => {
          if (mode === 'receive') return go(() => receivePackaging(pid, { typeId, qty: n, moveDate: date, ref: ref.trim() || undefined }), 'Đã ghi nhận vỏ', () => { setQty(''); setRef(''); });
          if (mode === 'return') {
            if (!(await ask({ action: 'iv.packaging_return', subject: `Gửi trả ${n} ${t?.name ?? 'vỏ'} về ${t?.supplier ?? 'nhà cung cấp'}` }))) return;
            return go(() => returnPackaging(pid, { typeId, qty: n, dispatchedOn: date, carrierName: carrier.trim() || undefined, waybill: ref.trim() || undefined }), (d) => `Đã lập chuyến gửi trả ${(d as { returnNo?: string })?.returnNo ?? ''}`, () => { setQty(''); setRef(''); });
          }
          const r = await ask({ action: 'iv.packaging_loss', subject: `Mất ${n} ${t?.name ?? 'vỏ'}`, details: ['Ký quỹ của số vỏ này ghi vào chi phí khác TK 811, không đòi lại được.'] });
          if (!r?.reason) return;
          go(() => losePackaging(pid, { typeId, qty: n, reason: r.reason! }), 'Đã ghi mất vỏ', () => setQty(''));
        }}>Ghi</button>
      </div>
      {mode === 'receive' && t && Number(t.depositPerUnit) > 0 && n > 0 && <p className="text-xs text-muted-foreground">Ghi Nợ TK 244 ký quỹ <Money value={String(Number(t.depositPerUnit) * n)} /> ₫, Có TK 331 {t.supplier}.</p>}
      {node}
    </div>
  );
}

export function SettleReturnForm({ r }: { r: PackagingBoard['returns'][number] }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [credited, setCredited] = useState(String(r.qty));
  const [kind, setKind] = useState<'OFFSET' | 'BANK'>('OFFSET');
  const c = Number(credited || 0);
  const rej = r.qty - c;
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className="block text-xs">Nhà cung cấp nhận lại<input inputMode="numeric" className={cn(ui.input, 'mt-1 block w-20 text-right')} value={credited} onChange={(e) => setCredited(digits(e.target.value))} /></label>
      <span className="text-xs text-muted-foreground">không nhận {rej >= 0 ? rej : '?'}</span>
      <label className="block text-xs">Hoàn ký quỹ
        <select className={cn(ui.input, 'mt-1 block')} value={kind} onChange={(e) => setKind(e.target.value as 'OFFSET' | 'BANK')}><option value="OFFSET">Trừ vào tiền phải trả</option><option value="BANK">Chuyển khoản về</option></select>
      </label>
      <button className={ui.small} disabled={busy || c < 0 || rej < 0} onClick={async () => {
        if (!(await ask({ action: 'iv.packaging_settle', subject: `${r.returnNo}: ${r.supplier} nhận lại ${c} / ${r.qty} vỏ`, details: rej > 0 ? [`${rej} vỏ không nhận lại: ký quỹ ghi chi phí khác TK 811.`] : undefined, reversible: false }))) return;
        go(() => settlePackagingReturn(r.id, { creditedQty: c, rejectedQty: rej, kind }), 'Đã ghi hoàn ký quỹ');
      }}>Ghi</button>
      {node}
    </div>
  );
}
