'use client';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ackAlert, runMix } from './actions';

export function RunButton({ pid }: { pid: string }) {
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={busy} onClick={() => start(async () => {
        const r = await runMix(pid);
        setMsg(r.error ?? `Đã tính lại: mở ${r.data?.opened ?? 0}, tự đóng ${r.data?.resolved ?? 0} cảnh báo`);
      })}>{busy ? 'Đang tính…' : 'Tính lại ngay'}</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

export function AckAlert({ id, subject }: { id: string; subject: string }) {
  const ask = useConfirm();
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input className={cn(ui.input, 'w-72')} aria-label="Kế hoạch xử lý" placeholder="Kế hoạch xử lý (ưu đãi web, chào giá doanh nghiệp…)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      <button className={ui.small} disabled={busy || note.trim().length < 10} onClick={async () => {
        if (!(await ask({ action: 'rm.mix_ack', subject, details: [note.trim()] }))) return;
        start(async () => setErr((await ackAlert(id, note.trim())).error ?? ''));
      }}>Ghi nhận</button>
      {err && <span className="block w-full text-xs text-destructive">{err}</span>}
    </span>
  );
}
