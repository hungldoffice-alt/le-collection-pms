'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { evaluateWaterQc, STERILIZATION_METHODS } from '@lc/shared';
import { addContainerMove, createBatch, createContainerAccount, patchContainerAccount, waterQc } from './actions';
import { TimeInput } from '@/components/pms/time-input';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}

type Wh = { id: string; name: string };
type Item = { id: string; code: string; name: string; unit: string };
type InLine = { itemId: string; name: string; qty: string; unit: string };

/** Ghi một mẻ sản xuất: thành phẩm, phế phẩm, nguyên liệu (lấy từ kho thì lập phiếu xuất cùng lúc) */
export function BatchForm({ pid, today, warehouses, items }: { pid: string; today: string; warehouses: Wh[]; items: Item[] }) {
  const { busy, go, node } = useRun();
  const [plant, setPlant] = useState<'WATER' | 'LAUNDRY'>('WATER');
  const [product, setProduct] = useState('Nước bình 20L');
  const [unit, setUnit] = useState('bình');
  const [runDate, setRunDate] = useState(today);
  const [output, setOutput] = useState('');
  const [scrap, setScrap] = useState('0');
  const [wh, setWh] = useState('');
  const [lines, setLines] = useState<InLine[]>([]);
  const [note, setNote] = useState('');
  const [plastic, setPlastic] = useState('');
  const [startHm, setStartHm] = useState('');
  const [endHm, setEndHm] = useState('');
  const [peakReason, setPeakReason] = useState('');
  // Phase 103: giờ chạy máy (giờ Việt Nam); kết thúc trước giờ bắt đầu = sang ngày hôm sau
  const runTimes = () => {
    if (!/^\d{2}:\d{2}$/.test(startHm) || !/^\d{2}:\d{2}$/.test(endHm)) return {};
    const st = new Date(`${runDate}T${startHm}:00+07:00`);
    let en = new Date(`${runDate}T${endHm}:00+07:00`);
    if (en <= st) en = new Date(en.getTime() + 864e5);
    return { startedAt: st.toISOString(), endedAt: en.toISOString(), ...(peakReason.trim() ? { peakOverrideReason: peakReason.trim() } : {}) };
  };
  const set = (i: number, k: keyof InLine, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v, ...(k === 'itemId' ? { name: items.find((x) => x.id === v)?.name ?? l.name, unit: items.find((x) => x.id === v)?.unit ?? l.unit } : {}) } : l)));
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <div className="grid gap-2 sm:grid-cols-3">
        <label>Xưởng<select className={cn(ui.input, 'mt-1')} value={plant} onChange={(e) => { const v = e.target.value as 'WATER' | 'LAUNDRY'; setPlant(v); setProduct(v === 'WATER' ? 'Nước bình 20L' : 'Đồ vải giặt'); setUnit(v === 'WATER' ? 'bình' : 'kg'); }}><option value="WATER">Nước đóng chai</option><option value="LAUNDRY">Giặt là</option></select></label>
        <label>Sản phẩm<input className={cn(ui.input, 'mt-1')} value={product} onChange={(e) => setProduct(e.target.value)} /></label>
        <label>Ngày sản xuất<DateInput className={cn(ui.input, 'mt-1')} value={runDate} onChange={(e) => setRunDate(e.target.value)} /></label>
        <label>Thành phẩm<input className={cn(ui.input, 'mt-1')} inputMode="decimal" value={output} onChange={(e) => setOutput(e.target.value.replace(/[^\d.]/g, ''))} /></label>
        <label>Phế phẩm (hỏng, giặt lại)<input className={cn(ui.input, 'mt-1')} inputMode="decimal" value={scrap} onChange={(e) => setScrap(e.target.value.replace(/[^\d.]/g, ''))} /></label>
        <label>Đơn vị<input className={cn(ui.input, 'mt-1')} value={unit} onChange={(e) => setUnit(e.target.value)} /></label>
        <label>Máy chạy từ (giờ)<TimeInput className={cn(ui.input, 'mt-1')} value={startHm} onChange={(e) => setStartHm(e.target.value)} /></label>
        <label>đến (giờ)<TimeInput className={cn(ui.input, 'mt-1')} value={endHm} onChange={(e) => setEndHm(e.target.value)} /></label>
        <label>Lý do chạy giờ cao điểm (nếu khẩn)<input className={cn(ui.input, 'mt-1')} value={peakReason} onChange={(e) => setPeakReason(e.target.value)} placeholder="Giờ cao điểm 17:30-22:30, thứ Hai đến thứ Bảy" /></label>
        {plant === 'WATER' && <label>Chai nhựa tránh được / đơn vị (ESG)<input className={cn(ui.input, 'mt-1')} inputMode="numeric" value={plastic} onChange={(e) => setPlastic(e.target.value.replace(/\D/g, ''))} placeholder="vd 1 bình thuỷ tinh = 1 chai" /></label>}
      </div>
      <fieldset className="space-y-2">
        <legend className="font-medium">Nguyên liệu (phôi, nắp, nhãn, hoá chất…)</legend>
        {lines.map((l, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <select className={cn(ui.input, 'w-56')} value={l.itemId} onChange={(e) => set(i, 'itemId', e.target.value)} aria-label="Mặt hàng trong kho"><option value="">Không lấy từ kho</option>{items.map((it) => <option key={it.id} value={it.id}>{it.code} {it.name}</option>)}</select>
            <input className={cn(ui.input, 'w-40')} placeholder="Tên" value={l.name} onChange={(e) => set(i, 'name', e.target.value)} aria-label="Tên nguyên liệu" />
            <input className={cn(ui.input, 'w-24')} placeholder="Số lượng" inputMode="decimal" value={l.qty} onChange={(e) => set(i, 'qty', e.target.value.replace(/[^\d.]/g, ''))} aria-label="Số lượng" />
            <input className={cn(ui.input, 'w-20')} placeholder="ĐVT" value={l.unit} onChange={(e) => set(i, 'unit', e.target.value)} aria-label="Đơn vị" />
            <button type="button" className={ui.small} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Bỏ</button>
          </div>
        ))}
        <button type="button" className={ui.small} onClick={() => setLines((ls) => [...ls, { itemId: '', name: '', qty: '', unit: '' }])}>Thêm nguyên liệu</button>
        {lines.some((l) => l.itemId) && (
          <label className="block">Kho xuất nguyên liệu<select className={cn(ui.input, 'mt-1 w-64')} value={wh} onChange={(e) => setWh(e.target.value)}><option value="">Chọn kho</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        )}
      </fieldset>
      <label className="block">Ghi chú<input className={cn(ui.input, 'mt-1')} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!output && 'sản lượng', !product.trim() && 'sản phẩm']} onClick={() => go(() => createBatch(pid, {
        plant, product, unit, runDate, outputQty: output, scrapQty: scrap || '0', note: note || undefined,
        inputs: lines.filter((l) => l.name.trim() && l.qty).map((l) => ({ ...(l.itemId ? { itemId: l.itemId } : {}), name: l.name, qty: l.qty, unit: l.unit || unit })),
        ...(wh ? { warehouseId: wh } : {}),
        ...(plant === 'WATER' && plastic ? { plasticAvoidedPerUnit: Number(plastic) } : {}),
        ...runTimes(),
      }), 'Đã ghi mẻ', () => { setOutput(''); setScrap('0'); setLines([]); setNote(''); setPeakReason(''); })}>Ghi mẻ sản xuất</GuardButton>
      {node}
    </div>
  );
}

type Prop = { id: string; name: string };
export function NewContainerAccount({ pid, props }: { pid: string; props: Prop[] }) {
  const { busy, go, node } = useRun();
  const [kind, setKind] = useState<'property' | 'customer'>('property');
  const [target, setTarget] = useState('');
  const [deposit, setDeposit] = useState('');
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label>Nơi nhận<select className={cn(ui.input, 'mt-1')} value={kind} onChange={(e) => { setKind(e.target.value as 'property' | 'customer'); setTarget(''); }}><option value="property">Cơ sở trong chuỗi</option><option value="customer">Khách sỉ bên ngoài</option></select></label>
      {kind === 'property'
        ? <label>Cơ sở<select className={cn(ui.input, 'mt-1')} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Chọn</option>{props.filter((p) => p.id !== pid).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        : <label>Tên khách<input className={cn(ui.input, 'mt-1')} value={target} onChange={(e) => setTarget(e.target.value)} /></label>}
      <label>Ký quỹ mỗi vỏ (₫)<input className={cn(ui.input, 'mt-1 w-32')} inputMode="numeric" value={deposit} onChange={(e) => setDeposit(e.target.value.replace(/\D/g, ''))} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!target && (kind === 'property' ? 'cơ sở' : 'tên khách'), deposit === '' && 'ký quỹ mỗi vỏ']} onClick={() => go(() => createContainerAccount(pid, { depositPerUnit: deposit, ...(kind === 'property' ? { counterpartyPropertyId: target } : { customerName: target }) }), 'Đã mở sổ vỏ bình', () => { setTarget(''); setDeposit(''); })}>Mở sổ vỏ bình</GuardButton>
      {node}
    </div>
  );
}

export type Lot = { id: string; batchNo: string; left: number };
export function ContainerMoveForm({ pid, id, outstanding, active, lots }: { pid: string; id: string; outstanding: number; active: boolean; lots: Lot[] }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [kind, setKind] = useState<'DELIVER' | 'RETURN' | 'LOSS'>('DELIVER');
  const [qty, setQty] = useState('');
  const [ref, setRef] = useState('');
  const [lot, setLot] = useState('');
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <select className={cn(ui.input, 'w-32')} value={kind} onChange={(e) => setKind(e.target.value as 'DELIVER' | 'RETURN' | 'LOSS')} aria-label="Loại"><option value="DELIVER" disabled={!active}>Giao bình</option><option value="RETURN">Nhận vỏ</option><option value="LOSS">Mất / vỡ vỏ</option></select>
        <input className={cn(ui.input, 'w-20')} inputMode="numeric" placeholder="SL" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} aria-label="Số vỏ" />
        {kind === 'DELIVER' && <select className={cn(ui.input, 'w-44')} value={lot} onChange={(e) => setLot(e.target.value)} aria-label="Lô nước đã đạt kiểm tra"><option value="">{lots.length ? 'Chọn lô đã đạt' : 'Chưa có lô đạt kiểm tra'}</option>{lots.map((l) => <option key={l.id} value={l.id}>{l.batchNo} (còn {l.left})</option>)}</select>}
        <input className={cn(ui.input, 'w-32')} placeholder="Số phiếu" value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Số phiếu" />
        <GuardButton className={ui.small} disabled={busy || (kind === 'DELIVER' && !lot)} missing={[!qty && 'số lượng']} onClick={async () => {
          let note: string | undefined;
          if (kind === 'LOSS') {
            const ok = await ask({ action: 'iv.container_loss', subject: `${qty} vỏ`, details: [`Nơi nhận đang giữ ${outstanding} vỏ`, 'Ký quỹ của số vỏ này giữ lại, không hoàn'] });
            if (!ok?.reason) return;
            note = ok.reason;
          }
          go(() => addContainerMove(pid, id, { kind, qty: Number(qty), ref: ref || undefined, note, ...(kind === 'DELIVER' ? { batchId: lot } : {}) }), 'Đã ghi', () => { setQty(''); setRef(''); });
        }}>Ghi</GuardButton>
        <button className={cn(ui.small, 'text-muted-foreground')} disabled={busy} onClick={() => go(() => patchContainerAccount(pid, id, { isActive: !active }), active ? 'Đã ngừng giao' : 'Đã mở lại')}>{active ? 'Ngừng giao' : 'Mở lại'}</button>
      </div>
      {node}
    </div>
  );
}

/** Phase 86: kiểm chất lượng lô nước trước khi giao (pH, TDS, tiệt trùng UV / ozone) */
export function WaterQcForm({ pid, id, batchNo, limits }: { pid: string; id: string; batchNo: string; limits: { phMin: number; phMax: number; tdsMaxPpm: number } }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [ph, setPh] = useState('');
  const [tds, setTds] = useState('');
  const [method, setMethod] = useState<(typeof STERILIZATION_METHODS)[number]>('UV');
  const [ok, setOk] = useState(true);
  const filled = ph !== '' && tds !== '';
  const ev = filled ? evaluateWaterQc({ ph: Number(ph), tdsPpm: Number(tds), sterilization: method, sterilizationOk: ok }, limits) : null;
  const submit = async (reject: boolean) => {
    let note: string | undefined;
    if (reject || (ev && !ev.passed)) {
      const c = await ask({ action: 'iv.water_qc_reject', subject: `Lô ${batchNo}`, details: [...(ev?.issues ?? []), 'Lô bị loại không giao được, phải sản xuất lại'] });
      if (!c) return;
      note = c.reason;
    }
    go(() => waterQc(pid, id, { ph: Number(ph), tdsPpm: Number(tds), sterilization: method, sterilizationOk: ok, ...(reject ? { decision: 'REJECT' } : {}), note }), reject || !ev?.passed ? 'Đã loại lô' : 'Lô đạt, được giao');
  };
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(ui.input, 'w-16')} inputMode="decimal" placeholder="pH" value={ph} onChange={(e) => setPh(e.target.value.replace(/[^\d.]/g, ''))} aria-label="pH" />
        <input className={cn(ui.input, 'w-20')} inputMode="numeric" placeholder="TDS ppm" value={tds} onChange={(e) => setTds(e.target.value.replace(/\D/g, ''))} aria-label="TDS (ppm)" />
        <select className={cn(ui.input, 'w-28')} value={method} onChange={(e) => setMethod(e.target.value as (typeof STERILIZATION_METHODS)[number])} aria-label="Tiệt trùng"><option value="UV">UV</option><option value="OZONE">Ozone</option><option value="UV_OZONE">UV + ozone</option></select>
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />Tiệt trùng đạt</label>
        <GuardButton className={ui.small} disabled={busy} missing={[!filled]} onClick={() => void submit(false)}>{ev && !ev.passed ? 'Ghi không đạt' : 'Ghi đạt'}</GuardButton>
        <GuardButton className={cn(ui.small, 'text-destructive')} disabled={busy} missing={[!filled]} onClick={() => void submit(true)}>Loại lô</GuardButton>
      </div>
      {ev && !ev.passed && <p className="text-xs text-destructive">{ev.issues.join('; ')}</p>}
      <p className="text-xs text-muted-foreground">Ngưỡng: pH {limits.phMin}–{limits.phMax}, TDS ≤ {limits.tdsMaxPpm} ppm</p>
      {node}
    </div>
  );
}
