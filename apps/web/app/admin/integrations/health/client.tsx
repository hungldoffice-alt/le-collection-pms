'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { checkIntegrations, resyncConnector } from './actions';

export function ResyncButton({ connector }: { connector: string }) {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => start(async () => { const r = await resyncConnector(connector); setErr(r.error); })}>{busy ? 'Đang chạy lại…' : 'Chạy lại hàng đợi'}</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

export function CheckButton() {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={busy} onClick={() => start(async () => { const r = await checkIntegrations(); setErr(r.error); })}>{busy ? 'Đang kiểm…' : 'Kiểm tra ngay'}</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
