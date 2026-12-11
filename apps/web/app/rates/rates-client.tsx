'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addPrice, createPlan, createService, deletePrice, setExchangeRate, setPackages, updatePlan, updateService } from './actions';
import { MEAL_PLAN, PKG_DEPTS, SERVICE_DEPTS } from './labels';

function useAct() {
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ error?: string }>, ok: string, done?: () => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setMsg(ok);
        done?.();
      }
    });
  const note = (err || msg) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}
const digits = (v: string) => v.replace(/\D/g, '');

export function PlanForm({ propertyId }: { propertyId: string }) {
  const [f, setF] = useState({ code: '', name: '', mealPlan: 'RO', refundable: true, description: '' });
  const { act, pending, note } = useAct();
  const ok = /^[A-Z0-9_-]{2,20}$/.test(f.code) && f.name.trim().length >= 2;
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Thêm mã giá</div>
      <input className={ui.input} placeholder="Mã (VD: BB, NRF, HONEY)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} aria-label="Mã giá" />
      <input className={ui.input} placeholder="Tên hiển thị" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Tên mã giá" />
      <select className={ui.input} value={f.mealPlan} onChange={(e) => setF({ ...f, mealPlan: e.target.value })} aria-label="Bữa ăn">
        {Object.entries(MEAL_PLAN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={!f.refundable} onChange={(e) => setF({ ...f, refundable: !e.target.checked })} />Không hoàn huỷ</label>
      <input className={ui.input} placeholder="Ghi chú điều kiện (tuỳ chọn)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Điều kiện" />
      <button className={cn(ui.primary, 'w-full')} disabled={pending || !ok} onClick={() => act(() => createPlan(propertyId, { ...f, name: f.name.trim(), description: f.description.trim() || undefined }), 'Đã thêm mã giá', () => setF({ code: '', name: '', mealPlan: 'RO', refundable: true, description: '' }))}>Thêm mã giá</button>
      <p className="text-2xs text-muted-foreground">Sau khi thêm, nhập giá theo hạng phòng và khoảng ngày. Gói ăn sáng nhập ở phần Gói kèm theo.</p>
      {note}
    </div>
  );
}

export function PlanToggle({ id, active }: { id: string; active: boolean }) {
  const { act, pending } = useAct();
  return <button className="underline disabled:opacity-50" disabled={pending} onClick={() => act(() => updatePlan(id, { isActive: !active }), '')}>{active ? 'Ngừng bán' : 'Bán lại'}</button>;
}

export function PriceForm({ planId, types, bd }: { planId: string; types: { id: string; name: string; baseRate: string }[]; bd: string }) {
  const [f, setF] = useState({ roomTypeId: types[0]?.id ?? '', fromDate: bd, toDate: bd, price: '' });
  const { act, pending, note } = useAct();
  const base = types.find((t) => t.id === f.roomTypeId)?.baseRate;
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="text-sm font-medium">Thêm giá theo mùa</div>
      <select className={ui.input} value={f.roomTypeId} onChange={(e) => setF({ ...f, roomTypeId: e.target.value })} aria-label="Hạng phòng">
        {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted-foreground">Từ ngày<input type="date" className={ui.input} value={f.fromDate} onChange={(e) => setF({ ...f, fromDate: e.target.value, toDate: f.toDate < e.target.value ? e.target.value : f.toDate })} /></label>
        <label className="text-xs text-muted-foreground">Đến ngày<input type="date" className={ui.input} min={f.fromDate} value={f.toDate} onChange={(e) => setF({ ...f, toDate: e.target.value })} /></label>
      </div>
      <input className={ui.input} inputMode="numeric" placeholder={base ? `Giá/đêm (giá công bố ${Number(base).toLocaleString('vi-VN')})` : 'Giá/đêm'} value={f.price} onChange={(e) => setF({ ...f, price: digits(e.target.value) })} aria-label="Giá mỗi đêm" />
      <button className={cn(ui.primary, 'w-full')} disabled={pending || !f.price || !f.roomTypeId} onClick={() => act(() => addPrice(planId, f), 'Đã thêm giá', () => setF({ ...f, price: '' }))}>Thêm giá</button>
      <p className="text-2xs text-muted-foreground">Khoảng ngày không được chồng lên khoảng đã có của cùng hạng phòng: xoá khoảng cũ trước nếu muốn đổi.</p>
      {note}
    </div>
  );
}

export function PriceDelete({ id }: { id: string }) {
  const { act, pending, note } = useAct();
  return <span className="inline-flex flex-col items-end"><button className="text-xs text-destructive underline disabled:opacity-50" disabled={pending} onClick={() => act(() => deletePrice(id), '')}>Xoá</button>{note}</span>;
}

type Pkg = { department: string; name: string; adultAmount: string; childAmount: string };
export function PackagesEditor({ planId, initial }: { planId: string; initial: Pkg[] }) {
  const [rows, setRows] = useState<Pkg[]>(initial);
  const { act, pending, note } = useAct();
  const set = (i: number, p: Partial<Pkg>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const ok = rows.every((r) => r.name.trim().length >= 2 && /^\d+$/.test(r.adultAmount) && /^\d*$/.test(r.childAmount));
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="text-sm font-medium">Gói kèm theo mỗi đêm</div>
      {rows.map((r, i) => (
        <div key={i} className="space-y-1.5 border-b pb-2 last:border-0">
          <div className="flex gap-2">
            <select className={ui.input} value={r.department} onChange={(e) => set(i, { department: e.target.value })} aria-label="Bộ phận doanh thu">{PKG_DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <button type="button" className={ui.small} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Bỏ</button>
          </div>
          <input className={ui.input} placeholder="Tên (VD: Ăn sáng)" value={r.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Tên gói" />
          <div className="grid grid-cols-2 gap-2">
            <input className={ui.input} inputMode="numeric" placeholder="Mỗi người lớn" value={r.adultAmount} onChange={(e) => set(i, { adultAmount: digits(e.target.value) })} aria-label="Giá người lớn" />
            <input className={ui.input} inputMode="numeric" placeholder="Mỗi trẻ em" value={r.childAmount} onChange={(e) => set(i, { childAmount: digits(e.target.value) })} aria-label="Giá trẻ em" />
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" className={ui.ghost} onClick={() => setRows([...rows, { department: 'FB_FOOD', name: 'Ăn sáng', adultAmount: '', childAmount: '' }])}>Thêm dòng</button>
        <button className={cn(ui.primary, 'flex-1')} disabled={pending || !ok} onClick={() => act(() => setPackages(planId, rows.map((r) => ({ ...r, name: r.name.trim(), childAmount: r.childAmount || '0' }))), 'Đã lưu gói')}>Lưu gói</button>
      </div>
      <p className="text-2xs text-muted-foreground">Night Audit lấy giá đêm trừ đi tiền gói (theo số người lớn, trẻ em) và ghi phần gói vào bộ phận đã chọn, để doanh thu phòng không lẫn tiền ăn sáng.</p>
      {note}
    </div>
  );
}

export function ServiceForm({ propertyId }: { propertyId: string }) {
  const [f, setF] = useState({ code: '', name: '', price: '', department: 'MISC', forHousekeeping: true });
  const { act, pending, note } = useAct();
  const ok = /^[A-Z0-9_-]{2,20}$/.test(f.code) && f.name.trim().length >= 2;
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Thêm dịch vụ đặc biệt</div>
      <input className={ui.input} placeholder="Mã (VD: CAKE)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} aria-label="Mã dịch vụ" />
      <input className={ui.input} placeholder="Tên (VD: Bánh sinh nhật)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Tên dịch vụ" />
      <input className={ui.input} inputMode="numeric" placeholder="Giá (để trống = tặng)" value={f.price} onChange={(e) => setF({ ...f, price: digits(e.target.value) })} aria-label="Giá" />
      <select className={ui.input} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} aria-label="Bộ phận doanh thu">{SERVICE_DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={f.forHousekeeping} onChange={(e) => setF({ ...f, forHousekeeping: e.target.checked })} />Buồng phòng chuẩn bị trong phòng</label>
      <button className={cn(ui.primary, 'w-full')} disabled={pending || !ok} onClick={() => act(() => createService(propertyId, { ...f, name: f.name.trim(), price: f.price || '0' }), 'Đã thêm dịch vụ', () => setF({ code: '', name: '', price: '', department: 'MISC', forHousekeeping: true }))}>Thêm dịch vụ</button>
      {note}
    </div>
  );
}

export function ServiceToggle({ id, active }: { id: string; active: boolean }) {
  const { act, pending } = useAct();
  return <button className="text-xs underline disabled:opacity-50" disabled={pending} onClick={() => act(() => updateService(id, { isActive: !active }), '')}>{active ? 'Ngừng dùng' : 'Dùng lại'}</button>;
}

export function FxForm({ bd, currencies }: { bd: string; currencies: string[] }) {
  const [f, setF] = useState({ currency: currencies[0], date: bd, rate: '' });
  const { act, pending, note } = useAct();
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Nhập tỷ giá</div>
      <div className="grid grid-cols-2 gap-2">
        <select className={ui.input} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} aria-label="Ngoại tệ">{currencies.map((c) => <option key={c}>{c}</option>)}</select>
        <input type="date" className={ui.input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Ngày áp dụng" />
      </div>
      <input className={ui.input} inputMode="decimal" placeholder="1 đơn vị = ? VND (VD: 25350)" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value.replace(/[^\d.]/g, '') })} aria-label="Tỷ giá" />
      <button className={cn(ui.primary, 'w-full')} disabled={pending || !/^\d+(\.\d{1,4})?$/.test(f.rate) || Number(f.rate) <= 0} onClick={() => act(() => setExchangeRate(f), `Đã lưu tỷ giá ${f.currency}`, () => setF({ ...f, rate: '' }))}>Lưu tỷ giá</button>
      <p className="text-2xs text-muted-foreground">Nhập lại cùng ngày thì ghi đè. Lễ tân quy đổi theo tỷ giá gần nhất trong 7 ngày trước ngày kinh doanh.</p>
      {note}
    </div>
  );
}

/** Chính sách huỷ / không đến của mã giá */
export function PolicyEditor({ id, refundable, value }: { id: string; refundable: boolean; value: { cancelFreeDays: number; cancelFeeNights: number; noShowFeeNights: number } }) {
  const [f, setF] = useState({ cancelFreeDays: String(value.cancelFreeDays), cancelFeeNights: String(value.cancelFeeNights), noShowFeeNights: String(value.noShowFeeNights) });
  const { act, pending, note } = useAct();
  const n = (s: string) => Number(s || '0');
  const changed = n(f.cancelFreeDays) !== value.cancelFreeDays || n(f.cancelFeeNights) !== value.cancelFeeNights || n(f.noShowFeeNights) !== value.noShowFeeNights;
  if (!refundable) return <p className="text-xs text-muted-foreground">Không hoàn huỷ: huỷ hoặc không đến đều thu toàn bộ tiền phòng.</p>;
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="text-sm font-medium">Chính sách huỷ, không đến</div>
      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-muted-foreground">Huỷ miễn phí trước (ngày)<input inputMode="numeric" className={ui.input} value={f.cancelFreeDays} onChange={(e) => setF({ ...f, cancelFreeDays: digits(e.target.value) })} /></label>
        <label className="text-xs text-muted-foreground">Huỷ muộn thu (đêm)<input inputMode="numeric" className={ui.input} value={f.cancelFeeNights} onChange={(e) => setF({ ...f, cancelFeeNights: digits(e.target.value) })} /></label>
        <label className="text-xs text-muted-foreground">Không đến thu (đêm)<input inputMode="numeric" className={ui.input} value={f.noShowFeeNights} onChange={(e) => setF({ ...f, noShowFeeNights: digits(e.target.value) })} /></label>
      </div>
      <button className={ui.small} disabled={pending || !changed} onClick={() => act(() => updatePlan(id, { cancelFreeDays: n(f.cancelFreeDays), cancelFeeNights: n(f.cancelFeeNights), noShowFeeNights: n(f.noShowFeeNights) }), 'Đã lưu chính sách')}>Lưu chính sách</button>
      {note}
    </div>
  );
}
