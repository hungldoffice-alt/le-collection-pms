'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { emailFlash } from './actions';

export function EmailFlashButton() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  return (
    <div className="flex items-center gap-2">
      {msg && <span role="status" className="text-sm text-muted-foreground">{msg}</span>}
      <button className={ui.ghost} disabled={pending} onClick={() => start(async () => { const r = await emailFlash(); setMsg(r.error ?? (r.data?.ok ? `Đã gửi cho ${r.data.recipients} người` : r.data?.error ?? 'Không gửi được')); })}>
        Gửi ngay (hôm qua)
      </button>
    </div>
  );
}
