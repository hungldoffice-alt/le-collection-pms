'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { clearException } from './actions';

export function ClearForm({ pid, id }: { pid: string; id: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Giải trình</button>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input className={cn(ui.input, 'w-72')} placeholder="Đã kiểm tra: … (ít nhất 10 ký tự)" value={note} onChange={(e) => setNote(e.target.value)} />
      <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 10 && 'ghi chú (ít nhất 10 ký tự)']} onClick={() => start(async () => { const r = await clearException(pid, id, note); setErr(r.error ?? ''); if (!r.error) setOpen(false); })}>Lưu</GuardButton>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
