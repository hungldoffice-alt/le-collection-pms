'use client';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { setAssetSpares, setAssetWarranty } from '../actions';
import type { Coverage } from '../types';

type Item = { id: string; code: string; name: string; unit: string };
type Supplier = { id: string; code: string; name: string };

/** Khai báo phụ tùng thiết yếu của một thiết bị (mỗi mã hàng tối thiểu 1) */
export function SparesEditor({ pid, assetId, items, current }: { pid: string; assetId: string; items: Item[]; current: Coverage['spares'] }) {
  const [rows, setRows] = useState(current.map((c) => ({ itemId: c.item.id, min: String(c.minSpareQty), note: c.note ?? '' })));
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const found = q.trim().length >= 2 ? items.filter((i) => `${i.code} ${i.name}`.toLowerCase().includes(q.trim().toLowerCase()) && !rows.some((r) => r.itemId === i.id)).slice(0, 8) : [];
  const name = (id: string) => items.find((i) => i.id === id);
  return (
    <div className="space-y-2 text-sm">
      {rows.map((r, i) => (
        <div key={r.itemId} className="flex flex-wrap items-center gap-2">
          <span className="min-w-56">{name(r.itemId)?.code} {name(r.itemId)?.name}</span>
          <span>tối thiểu</span>
          <input className={cn(ui.input, 'w-20')} inputMode="numeric" value={r.min} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, min: e.target.value.replace(/\D/g, '') } : y)))} />
          <span>{name(r.itemId)?.unit}</span>
          <input className={cn(ui.input, 'w-56')} value={r.note} placeholder="Ghi chú (vd thay mỗi 250 giờ)" aria-label="Ghi chú" onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)))} />
          <button className={ui.small} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Bỏ</button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(ui.input, 'w-72')} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm mã hàng trong kho để thêm" aria-label="Tìm mã hàng trong kho để thêm" />
        {found.map((i) => <button key={i.id} className={ui.small} onClick={() => { setRows((x) => [...x, { itemId: i.id, min: '1', note: '' }]); setQ(''); }}>{i.code} {i.name}</button>)}
      </div>
      <div className="flex items-center gap-2">
        <button className={ui.primary} disabled={pending || rows.some((r) => !r.min || Number(r.min) < 1)} onClick={() => start(async () => { const x = await setAssetSpares(pid, assetId, rows.map((r) => ({ itemId: r.itemId, minSpareQty: Number(r.min), note: r.note.trim() || undefined }))); setMsg(x.error ?? 'Đã lưu'); })}>Lưu phụ tùng</button>
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

/** Nhà cung cấp bảo hành, số giờ cam kết phản hồi, hạn bảo hành */
export function WarrantyForm({ pid, assetId, suppliers, w }: { pid: string; assetId: string; suppliers: Supplier[]; w: Coverage['warranty'] }) {
  const [sup, setSup] = useState(w.supplier?.id ?? '');
  const [sla, setSla] = useState(w.slaHours?.toString() ?? '');
  const [contact, setContact] = useState(w.contact ?? '');
  const [exp, setExp] = useState(w.expiresAt ?? '');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const opts = w.supplier && !suppliers.some((s) => s.id === w.supplier!.id) ? [w.supplier, ...suppliers] : suppliers;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <select aria-label="Nhà cung cấp" className={cn(ui.input, 'w-auto')} value={sup} onChange={(e) => setSup(e.target.value)}>
        <option value="">Chưa chọn nhà cung cấp bảo hành</option>
        {opts.map((s) => <option key={s.id} value={s.id}>{s.code} {s.name}</option>)}
      </select>
      <span>phản hồi trong</span>
      <input className={cn(ui.input, 'w-20')} inputMode="numeric" value={sla} onChange={(e) => setSla(e.target.value.replace(/\D/g, ''))} placeholder="4" />
      <span>giờ, hết hạn</span>
      <DateInput aria-label="Ngày hết hạn" value={exp} onChange={(e) => setExp(e.target.value)} className={cn(ui.input, 'w-auto')} />
      <input className={cn(ui.input, 'w-64')} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Đầu mối (tên, số điện thoại kỹ thuật hãng)" aria-label="Đầu mối (tên, số điện thoại kỹ thuật hãng)" />
      <button className={ui.primary} disabled={pending} onClick={() => start(async () => { const x = await setAssetWarranty(pid, assetId, { warrantySupplierId: sup || null, warrantySlaHours: sla ? Number(sla) : null, warrantyContact: contact.trim() || null, warrantyExpiresAt: exp || null }); setMsg(x.error ?? 'Đã lưu'); })}>Lưu bảo hành</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
