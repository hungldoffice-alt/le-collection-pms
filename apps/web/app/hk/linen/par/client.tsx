'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ackLinenPar, linenCount, linenStockIn, linenWriteOff, runLinenParCheck, saveLinenPar } from './actions';

function useRun() {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, ok?: () => void) => start(async () => { const r = await fn(); setErr(r.error); if (!r.error) ok?.(); });
  return { err, busy, go };
}
const digits = (v: string) => v.replace(/\D/g, '');

type Item = { id: string; code: string; name: string; perRoomQty: number; parPct: number; unitCost: string | null; expectedLifeCycles: number | null };

/** Định mức một loại đồ vải: số cái mỗi phòng một lượt, số lượt (300% = 3 lượt: trên giường, ở xưởng, trong kho), đơn giá, số lần giặt dự kiến */
export function ParItemRow({ item }: { item: Item }) {
  const [v, setV] = useState({ perRoomQty: String(item.perRoomQty), parTurns: String(item.parPct / 100).replace('.', ','), unitCost: item.unitCost ?? '', life: item.expectedLifeCycles ? String(item.expectedLifeCycles) : '' });
  const { err, busy, go } = useRun();
  const turns = Number(v.parTurns.replace(',', '.'));
  const valid = /^\d+$/.test(v.perRoomQty) && turns >= 1 && turns <= 10;
  return (
    <tr className="border-t border-border">
      <td className="py-1.5">{item.name}<div className="text-xs text-muted-foreground">{item.code}</div></td>
      <td><input aria-label="Số cái mỗi phòng" inputMode="numeric" className={cn(ui.input, 'w-16')} value={v.perRoomQty} onChange={(e) => setV({ ...v, perRoomQty: digits(e.target.value) })} /></td>
      <td><input aria-label="Định mức (lượt)" inputMode="decimal" className={cn(ui.input, 'w-16')} value={v.parTurns} onChange={(e) => setV({ ...v, parTurns: e.target.value.replace(/[^\d,.]/g, '') })} /></td>
      <td><div className="w-32"><MoneyInput aria-label="Đơn giá" value={v.unitCost} onValueChange={(x) => setV({ ...v, unitCost: x })} /></div></td>
      <td><input aria-label="Số lần giặt dự kiến" inputMode="numeric" className={cn(ui.input, 'w-20')} value={v.life} onChange={(e) => setV({ ...v, life: digits(e.target.value) })} /></td>
      <td>
        <GuardButton className={ui.small} disabled={busy} missing={[!valid]} onClick={() => go(() => saveLinenPar({ code: item.code, name: item.name, perRoomQty: Number(v.perRoomQty), parPct: Math.round(turns * 100), unitCost: v.unitCost || null, expectedLifeCycles: v.life ? Number(v.life) : null }))}>Lưu</GuardButton>
        {err && <div className="text-xs text-destructive">{err}</div>}
      </td>
    </tr>
  );
}

const STATES = [
  { v: 'ON_PROPERTY_CLEAN', l: 'Tại cơ sở (sạch, đang dùng)' },
  { v: 'IN_TRANSIT', l: 'Đang chuyển' },
  { v: 'AT_LAUNDRY_PLANT', l: 'Ở xưởng giặt' },
];

/** Nhập đồ vải mới hoặc số đầu kỳ, kiểm đếm tại cơ sở, ghi hỏng / mất (quản lý) */
export function StockForm({ propertyId, items, canWriteOff }: { propertyId: string; items: { id: string; name: string }[]; canWriteOff: boolean }) {
  const [mode, setMode] = useState<'in' | 'count' | 'off'>('in');
  const [itemId, setItemId] = useState(items[0]?.id ?? '');
  const [qty, setQty] = useState('');
  const [kind, setKind] = useState<'OPENING' | 'PURCHASE' | 'DISCARD' | 'LOST'>('PURCHASE');
  const [state, setState] = useState('ON_PROPERTY_CLEAN');
  const [reason, setReason] = useState('');
  const { err, busy, go } = useRun();
  const n = Number(qty || 'NaN');
  const needReason = mode !== 'in';
  const ok = itemId && Number.isInteger(n) && (mode === 'count' ? n >= 0 : n > 0) && (!needReason || reason.trim().length >= 10);
  const reset = () => { setQty(''); setReason(''); };
  const submit = () => {
    if (mode === 'in') return go(() => linenStockIn(propertyId, { itemId, qty: n, kind: kind === 'OPENING' ? 'OPENING' : 'PURCHASE', reason: reason.trim() || undefined }), reset);
    if (mode === 'count') return go(() => linenCount(propertyId, { itemId, counted: n, reason: reason.trim() }), reset);
    return go(() => linenWriteOff(propertyId, { itemId, qty: n, state, kind: kind === 'LOST' ? 'LOST' : 'DISCARD', reason: reason.trim() }), reset);
  };
  const tab = (m: typeof mode, label: string) => (
    <button className={cn('rounded-full border px-3 py-1 text-sm', mode === m ? 'border-brand bg-brand text-brand-fg' : 'border-border')} onClick={() => { setMode(m); setKind(m === 'off' ? 'DISCARD' : 'PURCHASE'); }}>{label}</button>
  );
  if (!items.length) return <p className="text-sm text-muted-foreground">Chưa có loại đồ vải nào đang dùng.</p>;
  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <div className="flex flex-wrap gap-2">
        {tab('in', 'Nhập đồ mới, số đầu kỳ')}
        {tab('count', 'Kiểm đếm tại cơ sở')}
        {canWriteOff && tab('off', 'Ghi hỏng, mất')}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-xs">Loại đồ vải
          <select className={cn(ui.input, 'w-48')} value={itemId} onChange={(e) => setItemId(e.target.value)}>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </label>
        {mode === 'in' && (
          <label className="block text-xs">Loại nhập
            <select className={cn(ui.input, 'w-40')} value={kind} onChange={(e) => setKind(e.target.value as 'OPENING' | 'PURCHASE')}>
              <option value="PURCHASE">Mua mới</option>
              <option value="OPENING">Số đầu kỳ</option>
            </select>
          </label>
        )}
        {mode === 'off' && (
          <>
            <label className="block text-xs">Đang ở
              <select className={cn(ui.input, 'w-52')} value={state} onChange={(e) => setState(e.target.value)}>
                {STATES.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
              </select>
            </label>
            <label className="block text-xs">Ghi là
              <select className={cn(ui.input, 'w-28')} value={kind} onChange={(e) => setKind(e.target.value as 'DISCARD' | 'LOST')}>
                <option value="DISCARD">Hỏng, huỷ</option>
                <option value="LOST">Mất</option>
              </select>
            </label>
          </>
        )}
        <label className="block text-xs">{mode === 'count' ? 'Đếm được (cái sạch, đang dùng)' : 'Số lượng'}
          <input inputMode="numeric" className={cn(ui.input, 'w-28')} value={qty} onChange={(e) => setQty(digits(e.target.value))} />
        </label>
        <label className="block min-w-64 flex-1 text-xs">{needReason ? 'Lý do (ít nhất 10 ký tự)' : 'Ghi chú (không bắt buộc)'}
          <input className={ui.input} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </label>
        <GuardButton className={ui.primary} disabled={busy} missing={[!ok]} onClick={submit}>{mode === 'in' ? 'Ghi nhập' : mode === 'count' ? 'Ghi kết quả đếm' : 'Ghi hỏng, mất'}</GuardButton>
      </div>
      {mode === 'count' && <p className="text-xs text-muted-foreground">Đếm cả đồ trên giường, trong tủ tầng và kho. Chênh lệch so với sổ được ghi thành một dòng điều chỉnh có lý do.</p>}
      {mode === 'off' && <p className="text-xs text-muted-foreground">Giá trị hao hụt tính theo đơn giá hiện tại và cộng vào chi phí đồ vải trên phòng có khách của cơ sở này.</p>}
      {err && <p className="text-sm text-destructive">{err}</p>}
    </div>
  );
}

export function AckParAlert({ id }: { id: string }) {
  const { err, busy, go } = useRun();
  return (
    <>
      <button className={ui.small} disabled={busy} onClick={() => go(() => ackLinenPar(id))}>Đã nắm</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </>
  );
}

export function ParCheckButton() {
  const { err, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={busy} onClick={() => go(() => runLinenParCheck())}>{busy ? 'Đang kiểm…' : 'Kiểm định mức ngay'}</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
