'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addBuffer, removeBuffer } from './actions';

/** Phase 73: thêm mùa đệm tồn kho (mùa mưa, biển động, cao điểm) */
export function BufferForm({ pid, today }: { pid: string; today: string }) {
  const [f, setF] = useState({ name: 'Mùa biển động', startDate: today, endDate: today, pct: '30', reason: '' });
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label>Tên<input className={cn(ui.input, 'mt-1 w-44')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="w-36">Từ ngày<DateInput className={cn(ui.input, 'mt-1')} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
      <label className="w-36">Đến ngày<DateInput className={cn(ui.input, 'mt-1')} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></label>
      <label>Cộng thêm (%)<input className={cn(ui.input, 'mt-1 w-20')} inputMode="numeric" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value.replace(/[^\d-]/g, '') })} /></label>
      <label>Lý do<input className={cn(ui.input, 'mt-1 w-56')} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!f.name.trim() && 'tên']} onClick={() => start(async () => {
        const r = await addBuffer(pid, { name: f.name, startDate: f.startDate, endDate: f.endDate, multiplierBp: 10000 + Number(f.pct || 0) * 100, reason: f.reason || undefined });
        setErr(r.error ?? '');
      })}>Thêm mùa</GuardButton>
      {err && <p role="alert" className="w-full text-destructive">{err}</p>}
    </div>
  );
}

export function RemoveBuffer({ pid, id }: { pid: string; id: string }) {
  const [busy, start] = useTransition();
  return <button className={ui.small} disabled={busy} onClick={() => start(async () => { await removeBuffer(pid, id); })}>Bỏ</button>;
}
