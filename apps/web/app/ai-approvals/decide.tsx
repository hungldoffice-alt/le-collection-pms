'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { decideAi } from './actions';

export function Decide({ id }: { id: string }) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const go = (approve: boolean) => start(async () => setErr((await decideAi(id, approve, note)).error));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input className={ui.input + ' max-w-xs'} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (bắt buộc khi từ chối)" aria-label="Ghi chú (bắt buộc khi từ chối)" />
      <button className={ui.small} disabled={busy} onClick={() => go(true)}>Duyệt</button>
      <button className={ui.small} disabled={busy} onClick={() => go(false)}>Từ chối</button>
      {err && <span className="text-sm text-destructive">{err}</span>}
    </div>
  );
}
