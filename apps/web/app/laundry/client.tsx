'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CLAIM_STATUS_LABEL, VALET_CONDITION_LABEL, VALET_CONDITIONS, VALET_SERVICE_LABEL, VALET_SERVICES, valetNeedsPhoto } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { cancelOrder, createB2bOrder, createLaundryClient, createValetOrder, decideClaim, deliverOrder, openClaim, patchLaundryClient, processOrder, readyOrder, settleClaim } from './actions';
import type { Batch, InHouse, LaundryClaim, LaundryClient, LaundryOrder } from './types';

const fmtLeft = (m: number) => (m < 0 ? `trễ ${Math.floor(-m / 60) ? `${Math.floor(-m / 60)} giờ ` : ''}${-m % 60} phút` : `còn ${Math.floor(m / 60) ? `${Math.floor(m / 60)} giờ ` : ''}${m % 60} phút`);

/** Đồng hồ hạn trả đồ khách: tính lại mỗi 30 giây khi tab đang mở (giá trị đầu lấy từ máy chủ) */
export function SlaTimer({ dueAt, initial }: { dueAt: string; initial: number }) {
  const [left, setLeft] = useState(initial);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') setLeft(Math.floor((Date.parse(dueAt) - Date.now()) / 60_000)); };
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [dueAt]);
  return <span className={cn('text-xs font-medium tabular-nums', left < 0 ? 'text-destructive' : left <= 60 ? 'text-warning' : 'text-muted-foreground')}>{fmtLeft(left)}</span>;
}

type ValetRow = { description: string; service: string; unitPrice: string; conditionCode: string; conditionNote: string };
const emptyRow = (): ValetRow => ({ description: '', service: 'WASH', unitPrice: '', conditionCode: 'GOOD', conditionNote: '' });

/** Nhận đồ giặt của khách đang ở: kê từng món, tình trạng trước giặt; món có vết / hỏng phải ghi rõ và chụp ảnh trước khi giặt */
export function ValetIntakeForm({ pid, guests, plants }: { pid: string; guests: InHouse[]; plants: { id: string; name: string }[] }) {
  const [resId, setResId] = useState(guests[0]?.id ?? '');
  const [plant, setPlant] = useState('');
  const [express, setExpress] = useState(false);
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<ValetRow[]>([emptyRow()]);
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const set = (i: number, k: keyof ValetRow, v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const bad = !resId || rows.some((r) => r.description.trim().length < 2 || (r.conditionCode !== 'GOOD' && r.conditionNote.trim().length < 3));
  if (!guests.length) return <p className={ui.empty}>Không có khách đang ở.</p>;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Khách</span>
          <select className={cn(ui.input, 'block w-72')} value={resId} onChange={(e) => setResId(e.target.value)}>
            {guests.map((g) => <option key={g.id} value={g.id}>Phòng {g.rooms.join(', ') || '-'} · {g.guestName} ({g.code})</option>)}
          </select></label>
        {plants.length > 0 && (
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">Giặt tại</span>
            <select className={cn(ui.input, 'block w-56')} value={plant} onChange={(e) => setPlant(e.target.value)}>
              <option value="">Cơ sở này</option>
              {plants.map((p) => <option key={p.id} value={p.id}>Xưởng {p.name}</option>)}
            </select></label>
        )}
        <label className="inline-flex h-9 items-center gap-1.5"><input type="checkbox" checked={express} onChange={(e) => setExpress(e.target.checked)} />Giặt nhanh (có phụ thu)</label>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-1.5 [&_th]:px-1.5">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Món</th><th>Dịch vụ</th><th className="text-right">Đơn giá</th><th>Tình trạng trước giặt</th><th>Ghi rõ vết / hỏng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              <td className="py-1 pr-1"><input aria-label={`Mô tả món đồ ${i + 1}`} className={ui.input} value={r.description} onChange={(e) => set(i, 'description', e.target.value)} placeholder="Áo sơ mi trắng nam" maxLength={120} /></td>
              <td className="pr-1"><select aria-label="Dịch vụ giặt" className={cn(ui.input, 'w-32')} value={r.service} onChange={(e) => set(i, 'service', e.target.value)}>{VALET_SERVICES.map((s) => <option key={s} value={s}>{VALET_SERVICE_LABEL[s]}</option>)}</select></td>
              <td className="w-36 pr-1"><MoneyInput aria-label={`Đơn giá món ${i + 1}`} value={r.unitPrice} onValueChange={(v) => set(i, 'unitPrice', v)} /></td>
              <td className="pr-1"><select aria-label="Tình trạng đồ" className={cn(ui.input, 'w-36')} value={r.conditionCode} onChange={(e) => set(i, 'conditionCode', e.target.value)}>{VALET_CONDITIONS.map((c) => <option key={c} value={c}>{VALET_CONDITION_LABEL[c]}</option>)}</select></td>
              <td className="pr-1"><input aria-label={`Ghi chú tình trạng món ${i + 1}`} className={ui.input} value={r.conditionNote} onChange={(e) => set(i, 'conditionNote', e.target.value)} placeholder={r.conditionCode === 'GOOD' ? '' : 'Vết cà phê ở cổ áo'} maxLength={300} disabled={r.conditionCode === 'GOOD'} /></td>
              <td>{rows.length > 1 && <button className={ui.small} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Bỏ</button>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="flex flex-wrap items-center gap-2">
        <button className={ui.ghost} onClick={() => setRows((r) => [...r, emptyRow()])} disabled={rows.length >= 60}>Thêm món</button>
        <input className={cn(ui.input, 'w-72')} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (yêu cầu của khách)" aria-label="Ghi chú (yêu cầu của khách)" maxLength={300} />
        <GuardButton className={ui.primary} disabled={pending} missing={[!!bad]} onClick={() => start(async () => {
          const r = await createValetOrder(pid, { reservationId: resId, plantPropertyId: plant || undefined, express, note: note.trim() || undefined, items: rows.map((x) => ({ description: x.description.trim(), service: x.service, unitPrice: x.unitPrice || '0', conditionCode: x.conditionCode, conditionNote: x.conditionNote.trim() || undefined })) });
          setMsg(r.error ?? r.message ?? '');
          if (!r.error) { setRows([emptyRow()]); setNote(''); setExpress(false); }
        })}>Lập phiếu giặt</GuardButton>
        {rows.some((r) => valetNeedsPhoto(r.conditionCode)) && <span className="text-xs text-warning">Món có vết / hỏng: chụp ảnh trên phiếu trước khi đưa vào giặt</span>}
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

/** Chụp / tải ảnh tình trạng món trước giặt */
export function ItemPhoto({ orderId, itemId, has }: { orderId: string; itemId: string; has: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const send = async (f: File) => {
    setBusy(true);
    const fd = new FormData();
    fd.append('file', f);
    const r = await fetch(`/laundry/photo?id=${orderId}&item=${itemId}`, { method: 'POST', body: fd });
    setBusy(false);
    if (!r.ok) setMsg((await r.json().catch(() => ({})))?.message ?? 'Không tải được ảnh');
    else { setMsg(''); router.refresh(); }
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = ''; }} />
      <button className={ui.small} disabled={busy} onClick={() => ref.current?.click()}>{has ? 'Chụp lại' : 'Chụp ảnh'}</button>
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </span>
  );
}

/** Thao tác trên phiếu: vào giặt (gắn mẻ), xong, giao, huỷ */
export function OrderActions({ o, batches, canPlant, canValet, isMgr }: { o: LaundryOrder; batches: Batch[]; canPlant: boolean; canValet: boolean; isMgr: boolean }) {
  const ask = useConfirm();
  const [batch, setBatch] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const fit = batches.filter((b) => !b.laundryStream || b.laundryStream === o.stream);
  const act = (fn: () => Promise<{ error?: string; message?: string }>) => start(async () => { const r = await fn(); setMsg(r.error ?? r.message ?? ''); });
  if (o.stream === 'CHAIN_INTERNAL_LINEN' && o.status !== 'RECEIVED' && o.status !== 'PROCESSING') return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canPlant && (o.status === 'RECEIVED' || (o.status === 'PROCESSING' && !o.batch)) && (
        <>
          <select aria-label="Mẻ giặt" className={cn(ui.input, 'w-48')} value={batch} onChange={(e) => setBatch(e.target.value)}>
            <option value="">{o.status === 'RECEIVED' ? 'Chưa gắn mẻ' : 'Chọn mẻ giặt'}</option>
            {fit.map((b) => <option key={b.id} value={b.id}>Mẻ {b.batchNo}</option>)}
          </select>
          <button className={ui.small} disabled={pending || (o.status === 'PROCESSING' && !batch)} onClick={() => act(() => processOrder(o.id, batch))}>{o.status === 'RECEIVED' ? 'Đưa vào giặt' : 'Gắn mẻ'}</button>
        </>
      )}
      {canPlant && o.status === 'PROCESSING' && <button className={ui.small} disabled={pending} onClick={() => act(() => readyOrder(o.id))}>Xong, chờ giao</button>}
      {o.stream === 'GUEST_VALET_ITEMIZED' && o.status === 'READY' && (canValet || canPlant) && (
        <button className={ui.primary} disabled={pending} onClick={async () => {
          const ok = await ask({ action: 'iv.laundry_deliver', subject: `${o.orderNo} · phòng ${o.roomNumber ?? '-'}`, details: [`Ghi ${Number(o.total).toLocaleString('vi-VN')} ₫${o.express ? ' (cộng phụ thu giặt nhanh)' : ''} vào folio của khách`] });
          if (ok) act(() => deliverOrder(o.id, {}));
        }}>Giao cho khách</button>
      )}
      {o.status !== 'DELIVERED' && o.status !== 'CANCELLED' && o.stream !== 'CHAIN_INTERNAL_LINEN' && (isMgr || (o.status === 'RECEIVED' && (canValet || canPlant))) && (
        <button className={ui.danger} disabled={pending} onClick={async () => {
          const ok = await ask({ action: 'iv.laundry_cancel', subject: o.orderNo });
          if (ok?.reason) act(() => cancelOrder(o.id, ok.reason!));
        }}>Huỷ phiếu</button>
      )}
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}

/** Ký nhận trên màn hình (ngón tay / bút) cho khách sỉ */
function SignaturePad({ onChange }: { onChange: (png: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const inked = useRef(0);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * e.currentTarget.width) / r.width, y: ((e.clientY - r.top) * e.currentTarget.height) / r.height };
  };
  const clear = () => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    inked.current = 0;
    onChange('');
  };
  useEffect(() => { clear(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-1">
      <canvas
        ref={ref}
        width={480}
        height={160}
        className="w-full max-w-md touch-none rounded-md border border-border bg-white"
        onPointerDown={(e) => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const g = e.currentTarget.getContext('2d')!; const p = pos(e); g.beginPath(); g.moveTo(p.x, p.y); }}
        onPointerMove={(e) => { if (!drawing.current) return; const g = e.currentTarget.getContext('2d')!; const p = pos(e); g.lineWidth = 2.5; g.lineCap = 'round'; g.strokeStyle = '#111827'; g.lineTo(p.x, p.y); g.stroke(); inked.current++; }}
        onPointerUp={(e) => { drawing.current = false; if (inked.current > 8) onChange(e.currentTarget.toDataURL('image/png')); }}
      />
      <button className={ui.small} onClick={clear}>Ký lại</button>
    </div>
  );
}

/** Giao hàng khách sỉ: đếm từng dòng (giao, hỏng), người nhận ký; hỏng / thiếu tự mở khiếu nại */
export function B2bDeliver({ o }: { o: LaundryOrder }) {
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState(o.items.map((i) => ({ itemId: i.id, deliveredQty: String(i.quantity), damagedQty: '0' })));
  const [name, setName] = useState('');
  const [sig, setSig] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  if (!open) return <button className={ui.primary} onClick={() => setOpen(true)}>Giao, ký nhận</button>;
  const n = (s: string) => (/^\d+$/.test(s) ? Number(s) : NaN);
  const bad = !name.trim() || !sig || lines.some((l, i) => !Number.isInteger(n(l.deliveredQty)) || !Number.isInteger(n(l.damagedQty)) || n(l.deliveredQty) + n(l.damagedQty) > o.items[i].quantity);
  return (
    <div className="w-full space-y-2 rounded-md border border-border p-3 text-sm">
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Dòng</th><th className="text-right">Nhận</th><th className="text-right">Giao</th><th className="text-right">Hỏng</th><th className="text-right">Thiếu</th></tr></thead>
        <tbody>
          {o.items.map((it, i) => {
            const short = it.quantity - (n(lines[i].deliveredQty) || 0) - (n(lines[i].damagedQty) || 0);
            return (
              <tr key={it.id} className="border-t border-border">
                <td className="py-1">{it.tag} · {it.description}</td>
                <td className="text-right tabular-nums">{it.quantity}</td>
                <td className="w-24 text-right"><input aria-label="Số lượng giao" className={cn(ui.input, 'text-right')} inputMode="numeric" value={lines[i].deliveredQty} onChange={(e) => setLines((x) => x.map((l, j) => (j === i ? { ...l, deliveredQty: e.target.value.replace(/\D/g, '') } : l)))} /></td>
                <td className="w-24 text-right"><input aria-label="Số lượng hỏng" className={cn(ui.input, 'text-right')} inputMode="numeric" value={lines[i].damagedQty} onChange={(e) => setLines((x) => x.map((l, j) => (j === i ? { ...l, damagedQty: e.target.value.replace(/\D/g, '') } : l)))} /></td>
                <td className={cn('text-right tabular-nums', short > 0 ? 'text-warning' : short < 0 ? 'text-destructive' : '')}>{short}</td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Người nhận hàng</span><input className={cn(ui.input, 'w-72')} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></label>
      <SignaturePad onChange={setSig} />
      <div className="flex flex-wrap items-center gap-2">
        <GuardButton className={ui.primary} disabled={pending} missing={[!!bad]} onClick={() => start(async () => {
          const r = await deliverOrder(o.id, { signoffName: name.trim(), signaturePng: sig, lines: lines.map((l) => ({ itemId: l.itemId, deliveredQty: n(l.deliveredQty), damagedQty: n(l.damagedQty) })) });
          setMsg(r.error ?? r.message ?? '');
          if (!r.error) setOpen(false);
        })}>Chốt giao hàng</GuardButton>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
        <span className="text-xs text-muted-foreground">Dòng có hỏng / thiếu tự mở khiếu nại để quản lý xem xét.</span>
        {msg && <span className="text-xs text-destructive">{msg}</span>}
      </div>
    </div>
  );
}

/** Lập phiếu khách sỉ */
export function B2bOrderForm({ pid, clients }: { pid: string; clients: LaundryClient[] }) {
  const active = clients.filter((c) => c.isActive);
  const [clientId, setClientId] = useState(active[0]?.id ?? '');
  const [rows, setRows] = useState([{ description: '', quantity: '', unitPrice: '' }]);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  if (!active.length) return <p className="text-sm text-muted-foreground">Thêm khách sỉ trước khi lập phiếu.</p>;
  const bad = !clientId || rows.some((r) => r.description.trim().length < 2 || !/^[1-9]\d*$/.test(r.quantity));
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Khách sỉ</span>
        <select className={cn(ui.input, 'block w-72')} value={clientId} onChange={(e) => setClientId(e.target.value)}>{active.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <input className={cn(ui.input, 'w-64')} value={r.description} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)))} placeholder="Khăn tắm 70x140" maxLength={120} />
          <input className={cn(ui.input, 'w-24 text-right')} inputMode="numeric" value={r.quantity} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, quantity: e.target.value.replace(/\D/g, '') } : y)))} placeholder="Số lượng" aria-label="Số lượng" />
          <div className="w-36"><MoneyInput aria-label="Đơn giá" value={r.unitPrice} onValueChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, unitPrice: v } : y)))} placeholder="Đơn giá" /></div>
          {rows.length > 1 && <button className={ui.small} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Bỏ</button>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button className={ui.ghost} onClick={() => setRows((x) => [...x, { description: '', quantity: '', unitPrice: '' }])} disabled={rows.length >= 60}>Thêm dòng</button>
        <input className={cn(ui.input, 'w-64')} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú" aria-label="Ghi chú" maxLength={300} />
        <GuardButton className={ui.primary} disabled={pending} missing={[!!bad]} onClick={() => start(async () => {
          const r = await createB2bOrder(pid, { clientId, note: note.trim() || undefined, items: rows.map((x) => ({ description: x.description.trim(), quantity: Number(x.quantity), unitPrice: x.unitPrice || undefined })) });
          setMsg(r.error ?? r.message ?? '');
          if (!r.error) { setRows([{ description: '', quantity: '', unitPrice: '' }]); setNote(''); }
        })}>Nhận hàng khách sỉ</GuardButton>
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

export function ClientForm({ pid }: { pid: string }) {
  const [f, setF] = useState({ code: '', name: '', taxCode: '', contactName: '', phone: '', claimDays: '7' });
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const bad = !/^[A-Z0-9_-]{2,20}$/.test(f.code) || f.name.trim().length < 2 || !/^\d+$/.test(f.claimDays);
  const inp = (k: keyof typeof f, ph: string, w = 'w-40') => <input className={cn(ui.input, w)} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: k === 'code' ? e.target.value.toUpperCase() : e.target.value })} />;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {inp('code', 'Mã (vd KS_ABC)', 'w-36')}{inp('name', 'Tên khách sỉ', 'w-60')}{inp('taxCode', 'Mã số thuế')}{inp('contactName', 'Người liên hệ')}{inp('phone', 'Điện thoại', 'w-32')}
      <label className="inline-flex items-center gap-1 text-xs text-muted-foreground">Khiếu nại trong<input className={cn(ui.input, 'w-16 text-right')} inputMode="numeric" value={f.claimDays} onChange={(e) => setF({ ...f, claimDays: e.target.value.replace(/\D/g, '') })} />ngày</label>
      <GuardButton className={ui.primary} disabled={pending} missing={[!!bad]} onClick={() => start(async () => {
        const r = await createLaundryClient(pid, { code: f.code, name: f.name.trim(), taxCode: f.taxCode.trim() || undefined, contactName: f.contactName.trim() || undefined, phone: f.phone.trim() || undefined, claimDays: Number(f.claimDays) });
        setMsg(r.error ?? r.message ?? '');
        if (!r.error) setF({ code: '', name: '', taxCode: '', contactName: '', phone: '', claimDays: '7' });
      })}>Thêm khách sỉ</GuardButton>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}

export function ClientToggle({ c }: { c: LaundryClient }) {
  const [pending, start] = useTransition();
  return <button className={ui.small} disabled={pending} onClick={() => start(async () => { await patchLaundryClient(c.id, { isActive: !c.isActive }); })}>{c.isActive ? 'Ngừng' : 'Dùng lại'}</button>;
}

/** Mở khiếu nại trên phiếu đã giao (trong hạn khiếu nại) */
export function ClaimOpen({ o }: { o: LaundryOrder }) {
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState('');
  const [kind, setKind] = useState('DAMAGE');
  const [qty, setQty] = useState('1');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Mở khiếu nại</button>;
  return (
    <div className="flex w-full flex-wrap items-center gap-2 text-sm">
      <select aria-label="Món đồ khiếu nại" className={cn(ui.input, 'w-48')} value={itemId} onChange={(e) => setItemId(e.target.value)}><option value="">Cả phiếu</option>{o.items.map((i) => <option key={i.id} value={i.id}>{i.tag} · {i.description}</option>)}</select>
      <select aria-label="Loại khiếu nại" className={cn(ui.input, 'w-32')} value={kind} onChange={(e) => setKind(e.target.value)}><option value="DAMAGE">Hỏng</option><option value="LOSS">Mất / thiếu</option><option value="STAIN">Còn vết bẩn</option><option value="OTHER">Khác</option></select>
      <input aria-label="Số lượng" className={cn(ui.input, 'w-20 text-right')} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} />
      <input className={cn(ui.input, 'w-64')} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Mô tả khiếu nại" aria-label="Mô tả khiếu nại" maxLength={500} />
      <div className="w-36"><MoneyInput aria-label="Số tiền yêu cầu bồi thường" value={amount} onValueChange={setAmount} placeholder="Yêu cầu bồi thường" /></div>
      <GuardButton className={ui.primary} disabled={pending || !/^[1-9]\d*$/.test(qty)} missing={[desc.trim().length < 5 && 'mô tả (ít nhất 5 ký tự)']} onClick={() => start(async () => {
        const r = await openClaim(o.id, { itemId: itemId || undefined, kind, quantity: Number(qty), description: desc.trim(), amountClaimed: amount || undefined });
        setMsg(r.error ?? r.message ?? '');
        if (!r.error) setOpen(false);
      })}>Mở</GuardButton>
      <button className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </div>
  );
}

/** Quyết định / tất toán khiếu nại */
export function ClaimActions({ c, canDecide, canSettle }: { c: LaundryClaim; canDecide: boolean; canSettle: boolean }) {
  const ask = useConfirm();
  const [amount, setAmount] = useState(c.amountClaimed !== '0' ? c.amountClaimed : '');
  const [ref, setRef] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const decide = async (decision: 'ACCEPTED' | 'REJECTED') => {
    const ok = await ask({ action: 'iv.laundry_claim_decide', subject: `${c.claimNo} · ${CLAIM_STATUS_LABEL[decision]}`, details: decision === 'ACCEPTED' ? [`Bồi thường ${Number(amount || 0).toLocaleString('vi-VN')} ₫`] : [] });
    if (!ok?.reason) return;
    start(async () => { const r = await decideClaim(c.id, { decision, amountAccepted: decision === 'ACCEPTED' ? amount || '0' : undefined, note: ok.reason }); setMsg(r.error ?? ''); });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {c.status === 'OPEN' && canDecide && (
        <>
          <div className="w-36"><MoneyInput aria-label="Số tiền bồi thường" value={amount} onValueChange={setAmount} placeholder="Số bồi thường" /></div>
          <GuardButton className={ui.small} disabled={pending} missing={[!amount && 'số tiền']} onClick={() => void decide('ACCEPTED')}>Chấp nhận</GuardButton>
          <button className={ui.small} disabled={pending} onClick={() => void decide('REJECTED')}>Từ chối</button>
        </>
      )}
      {c.status === 'ACCEPTED' && canSettle && (
        <>
          <input className={cn(ui.input, 'w-48')} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Số chứng từ chi / giảm trừ" aria-label="Số chứng từ chi / giảm trừ" maxLength={120} />
          <GuardButton className={ui.small} disabled={pending} missing={[ref.trim().length < 3 && 'số tham chiếu (ít nhất 3 ký tự)']} onClick={() => start(async () => { const r = await settleClaim(c.id, ref.trim()); setMsg(r.error ?? ''); })}>Đã bồi thường</GuardButton>
        </>
      )}
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </div>
  );
}
