'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { acceptOffer, cancelOffer, generateOffers } from './actions';

function useRun() {
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, ok: (d: unknown) => string) => start(async () => {
    const r = await fn();
    setMsg(r.error ?? ok(r.data));
  });
  return { msg, busy, go };
}

export function GenerateButton({ pid }: { pid: string }) {
  const { msg, busy, go } = useRun();
  return (
    <div className="flex items-center gap-2">
      <button className={ui.primary} disabled={busy} onClick={() => go(() => generateOffers(pid), (d) => `Đã tạo ${(d as { created: number }).created} lời mời`)}>Tạo lời mời cho khách sắp đến</button>
      {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
    </div>
  );
}

export function OfferActions({ id, token }: { id: string; token: string | null }) {
  const { msg, busy, go } = useRun();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {token && <button className={ui.small} onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/upgrade/${token}`).then(() => setCopied(true))}>{copied ? 'Đã chép link' : 'Chép link gửi khách'}</button>}
      <button className={ui.small} disabled={busy} onClick={() => go(() => acceptOffer(id), (d) => `Đã chuyển sang phòng ${(d as { room: string }).room}`)}>Khách nhận</button>
      <button className={ui.small} disabled={busy} onClick={() => go(() => cancelOffer(id), () => 'Đã huỷ lời mời')}>Huỷ</button>
      {msg && <span className="w-full text-right text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
