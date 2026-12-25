'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { vnd } from '@/lib/api';
import { useConfirm } from '@/components/pms/confirm';
import { DateInput } from '@/components/pms/date-input';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addCeiling, checkPrice, decideHold, voidCeiling, type PriceCheck } from './actions';

type Opt = { id: string; code: string; name: string };
const pct = (bp: number | null) => (bp === null ? '' : `${bp > 0 ? '+' : ''}${String(Math.round(bp) / 100).replace('.', ',')}%`);

/** Duyệt / từ chối: hỏi lại, lý do ghi vào nhật ký (ít nhất 10 ký tự) */
export function DecideHold({ id, subject }: { id: string; subject: string }) {
  const ask = useConfirm();
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = async (decision: 'APPROVE' | 'REJECT') => {
    const ok = await ask({ action: decision === 'APPROVE' ? 'pc.price_override' : 'pc.price_reject', subject, details: decision === 'APPROVE' ? ['Đơn / phiếu nhận hàng đi tiếp với giá này', 'Lý do lưu vào nhật ký kiểm soát'] : ['Không nhận hàng được với giá này: huỷ đơn hoặc lập lại với giá khác'], danger: decision === 'REJECT' });
    if (!ok?.reason) return;
    start(async () => setErr((await decideHold(id, decision, ok.reason!)).error));
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button className={ui.small} disabled={busy} onClick={() => go('APPROVE')}>Duyệt</button>
      <button className={ui.ghost} disabled={busy} onClick={() => go('REJECT')}>Từ chối</button>
      {err && <span className="block text-xs text-destructive">{err}</span>}
    </span>
  );
}

export function CeilingForm({ suppliers, items, today }: { suppliers: Opt[]; items: Opt[]; today: string }) {
  const [supplierId, setSupplier] = useState('');
  const [itemId, setItem] = useState('');
  const [max, setMax] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState('');
  const [ref, setRef] = useState('');
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  const valid = supplierId && itemId && /^\d+$/.test(max) && BigInt(max) > 0n && from && ref.trim().length >= 2 && (!to || to >= from);
  return (
    <form
      className="flex flex-wrap items-end gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addCeiling({ supplierId, itemId, maxUnitPrice: max, validFrom: from, validTo: to || undefined, contractRef: ref.trim() });
          setErr(r.error);
          setOk(!r.error);
          if (!r.error) { setMax(''); setRef(''); }
        });
      }}
    >
      <label className="block text-xs">Nhà cung cấp
        <select className={cn(ui.input, 'block w-56')} value={supplierId} onChange={(e) => setSupplier(e.target.value)} required>
          <option value="">Chọn…</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} {s.name}</option>)}
        </select>
      </label>
      <label className="block text-xs">Mặt hàng
        <select className={cn(ui.input, 'block w-56')} value={itemId} onChange={(e) => setItem(e.target.value)} required>
          <option value="">Chọn…</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.code} {i.name}</option>)}
        </select>
      </label>
      <label className="block text-xs">Giá trần (chưa thuế)<div className="w-36"><MoneyInput value={max} onValueChange={setMax} aria-label="Giá trần" /></div></label>
      <label className="block text-xs">Từ ngày<div className="w-36"><DateInput value={from} onChange={(e) => setFrom(e.target.value)} className={ui.input} /></div></label>
      <label className="block text-xs">Đến ngày (bỏ trống = không hạn)<div className="w-36"><DateInput value={to} onChange={(e) => setTo(e.target.value)} className={ui.input} /></div></label>
      <label className="block text-xs">Số hợp đồng / bảng giá<input className={cn(ui.input, 'block w-44')} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!valid]}>Thêm giá trần</GuardButton>
      {ok && <span className="text-xs text-success">Đã thêm</span>}
      {err && <span className="w-full text-xs text-destructive">{err}</span>}
    </form>
  );
}

export function VoidCeiling({ id }: { id: string }) {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span>
      <button className={ui.ghost} disabled={busy} onClick={() => start(async () => setErr((await voidCeiling(id)).error))}>Ngừng</button>
      {err && <span className="block text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Thử giá trước khi lập đơn: so với giá trần còn hiệu lực và bình quân các lần nhập gần đây */
export function PriceTry({ propertyId, suppliers, items }: { propertyId: string; suppliers: Opt[]; items: Opt[] }) {
  const [supplierId, setSupplier] = useState('');
  const [itemId, setItem] = useState('');
  const [price, setPrice] = useState('');
  const [res, setRes] = useState<PriceCheck>();
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2">
      <form className="flex flex-wrap items-end gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await checkPrice({ propertyId, supplierId, itemId, unitPrice: price }); setErr(r.error); setRes(r.result); }); }}>
        <select className={cn(ui.input, 'w-56')} value={supplierId} onChange={(e) => setSupplier(e.target.value)} aria-label="Nhà cung cấp" required>
          <option value="">Nhà cung cấp…</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} {s.name}</option>)}
        </select>
        <select className={cn(ui.input, 'w-56')} value={itemId} onChange={(e) => setItem(e.target.value)} aria-label="Mặt hàng" required>
          <option value="">Mặt hàng…</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.code} {i.name}</option>)}
        </select>
        <div className="w-36"><MoneyInput value={price} onValueChange={setPrice} aria-label="Đơn giá" placeholder="Đơn giá" /></div>
        <GuardButton className={ui.small} disabled={busy} missing={[!supplierId && 'nhà cung cấp', !itemId && 'mặt hàng', !/^\d+$/.test(price) && 'đơn giá']}>Thử giá</GuardButton>
      </form>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {res && (
        <div className={cn('rounded-lg border p-3 text-sm', res.held ? 'border-warning/40 bg-warning/10' : 'border-success/40 bg-success/10')}>
          <p className="font-medium">{res.held ? `Sẽ bị giữ chờ duyệt: ${res.reasonLabels.join(', ')}` : 'Giá này đi tiếp được, không cần duyệt'}</p>
          <p className="text-xs text-muted-foreground">
            Giá trần: {res.ceiling ? `${vnd(res.ceiling.maxUnitPrice)} ₫ (${res.ceiling.contractRef})` : 'chưa có'} · Bình quân {res.config.windowDays} ngày: {res.avg ? `${vnd(res.avg)} ₫ (${res.avgScope === 'PROPERTY' ? 'cơ sở' : 'cả chuỗi'}, ${res.avgLines} lần nhập) ${pct(res.varianceBp)}` : 'chưa có lần nhập nào'} · ngưỡng tăng {String(res.config.spikeBp / 100).replace('.', ',')}%
          </p>
        </div>
      )}
    </div>
  );
}
