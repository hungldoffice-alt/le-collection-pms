'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { INSPECTION_FREQ_LABEL, INSPECTION_KIND_LABEL, type InspectionFrequencyCode, type InspectionKindCode } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { useRealtime } from '@/lib/realtime';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ackAlert, createCheckpoint, rotateQr, socketTicket, updateCheckpoint } from './actions';

const KINDS = Object.keys(INSPECTION_KIND_LABEL) as InspectionKindCode[];
const FREQS = Object.keys(INSPECTION_FREQ_LABEL) as InspectionFrequencyCode[];

/** Cảnh báo mới (bất thường / bỏ sót) đến ngay khi trang đang mở */
export function InspectionAlertsLive({ pid }: { pid: string }) {
  const router = useRouter();
  const [last, setLast] = useState<string | null>(null);
  useRealtime({ rooms: [`property:${pid}`], ticket: socketTicket, onReconnect: () => router.refresh(), handlers: { 'inspection.alert': (p: unknown) => { setLast((p as { message?: string }).message ?? 'Có cảnh báo mới'); router.refresh(); } } });
  if (!last) return null;
  return <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm font-medium text-destructive">{last}</p>;
}

export function AckForm({ pid, id }: { pid: string; id: string }) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Đã xử lý thế nào (kiểm bù, thay bình, gọi bảo trì…)" aria-label="Đã xử lý thế nào (kiểm bù, thay bình, gọi bảo trì…)" className={cn(ui.input, 'w-80')} />
      <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => start(async () => setErr((await ackAlert(pid, id, note)).error ?? ''))}>Đã xử lý</GuardButton>
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </div>
  );
}

export function CheckpointForm({ pid }: { pid: string }) {
  const [f, setF] = useState({ code: '', name: '', kind: 'FIRE_EXTINGUISHER' as InspectionKindCode, location: '', frequency: 'DAILY' as InspectionFrequencyCode, requiresPhoto: true });
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label>Mã<input value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="BCC-01" className={cn(ui.input, 'mt-1 w-28')} /></label>
      <label>Tên<input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Bình CO2 sảnh tầng 1" className={cn(ui.input, 'mt-1 w-56')} /></label>
      <label>Loại<select value={f.kind} onChange={(e) => set('kind', e.target.value)} className={cn(ui.input, 'mt-1')}>{KINDS.map((k) => <option key={k} value={k}>{INSPECTION_KIND_LABEL[k]}</option>)}</select></label>
      <label>Vị trí<input value={f.location} onChange={(e) => set('location', e.target.value)} className={cn(ui.input, 'mt-1 w-40')} /></label>
      <label>Tần suất<select value={f.frequency} onChange={(e) => set('frequency', e.target.value)} className={cn(ui.input, 'mt-1')}>{FREQS.map((k) => <option key={k} value={k}>{INSPECTION_FREQ_LABEL[k]}</option>)}</select></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={f.requiresPhoto} onChange={(e) => set('requiresPhoto', e.target.checked)} />Bắt buộc ảnh</label>
      <GuardButton className={ui.primary} disabled={busy} missing={[!f.code && 'mã', f.name.length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => start(async () => { const r = await createCheckpoint(pid, { ...f, location: f.location || undefined }); setMsg(r.error ? { err: r.error } : { ok: 'Đã thêm, nhớ in tem QR' }); if (!r.error) setF((x) => ({ ...x, code: '', name: '', location: '' })); })}>Thêm điểm</GuardButton>
      {msg.err && <p role="alert" className="w-full text-destructive">{msg.err}</p>}
      {msg.ok && <p className="w-full text-success">{msg.ok}</p>}
    </div>
  );
}

type Cp = { id: string; code: string; name: string; kindLabel: string; location: string | null; frequency: InspectionFrequencyCode; requiresPhoto: boolean; isActive: boolean };
export function CheckpointAdmin({ pid, rows }: { pid: string; rows: Cp[] }) {
  const ask = useConfirm();
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  if (!rows.length) return null;
  return (
    <div className="space-y-1">
      <ul className="divide-y divide-border rounded-md border border-border text-sm">
        {rows.map((c) => (
          <li key={c.id} className={cn('flex flex-wrap items-center justify-between gap-2 px-3 py-2', !c.isActive && 'text-muted-foreground')}>
            <span><span className="font-medium">{c.code}</span> {c.name} · {c.kindLabel} · {INSPECTION_FREQ_LABEL[c.frequency]}{c.requiresPhoto ? ' · có ảnh' : ''}{!c.isActive && ' · ngừng theo dõi'}</span>
            <span className="flex gap-1">
              <button className={ui.small} disabled={busy} onClick={() => start(async () => setErr((await updateCheckpoint(pid, c.id, { isActive: !c.isActive })).error ?? ''))}>{c.isActive ? 'Ngừng theo dõi' : 'Theo dõi lại'}</button>
              <button className={ui.small} disabled={busy} onClick={() => start(async () => { if (!(await ask({ action: 'hk.inspection_qr_rotate', subject: `${c.code} ${c.name}` }))) return; setErr((await rotateQr(pid, c.id)).error ?? ''); })}>Đổi tem QR</button>
            </span>
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
}
