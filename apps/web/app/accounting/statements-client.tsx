'use client';
import { useState, useTransition } from 'react';
import { vnd } from '@/lib/api';
import { cn } from '@/lib/utils';
import { fileVat, revokeVat } from './actions';

export function VatActions({ period, status, canFile, isAdmin, blocked }: { period: string; status: 'FILED' | 'REVOKED' | null; canFile: boolean; isAdmin: boolean; blocked: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [reason, setReason] = useState('');
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, ok: (d: never) => string) =>
    start(async () => {
      setMsg('');
      setErr('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else setMsg(ok(r.data as never));
    });
  return (
    <div className="space-y-2 text-sm">
      {status !== 'FILED' && canFile && (
        <button disabled={pending || blocked} className="rounded-md bg-brand px-3 py-1.5 font-medium text-brand-fg disabled:opacity-50" onClick={() => go(() => fileVat(period), (d: { payable: string; carryForward: string }) => `Đã chốt: phải nộp ${vnd(d.payable)} đ, chuyển kỳ sau ${vnd(d.carryForward)} đ`)}>
          Chốt tờ khai và bù trừ thuế
        </button>
      )}
      {status === 'FILED' && isAdmin && (
        <div className="flex flex-wrap gap-1">
          <input className="rounded border border-border px-2 py-1 text-xs" placeholder="Lý do huỷ chốt" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button disabled={pending || reason.length < 5} className="rounded-md border border-border px-2 py-1 text-xs disabled:opacity-50" onClick={() => go(() => revokeVat(period, reason), () => 'Đã huỷ chốt, bút toán bù trừ đã đảo')}>Huỷ chốt</button>
        </div>
      )}
      {(msg || err) && <p className={cn('text-xs', err ? 'text-red-700' : 'text-emerald-700')}>{err || msg}</p>}
    </div>
  );
}
