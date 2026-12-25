'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { vnd } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { fileVat, revokeVat } from './actions';

export function VatActions({ period, status, canFile, isAdmin, blocked }: { period: string; status: 'FILED' | 'REVOKED' | null; canFile: boolean; isAdmin: boolean; blocked: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [reason, setReason] = useState('');
  const go = <T,>(fn: () => Promise<{ error?: string; data?: T }>, ok: (d: T) => string) =>
    start(async () => {
      setMsg('');
      setErr('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else if (r.data !== undefined) setMsg(ok(r.data));
    });
  return (
    <div className="space-y-2 text-sm">
      {status !== 'FILED' && canFile && (
        <button disabled={pending || blocked} className={ui.primary} onClick={() => go(() => fileVat(period), (d: { payable: string; carryForward: string }) => `Đã chốt: phải nộp ${vnd(d.payable)} đ, chuyển kỳ sau ${vnd(d.carryForward)} đ`)}>
          Chốt tờ khai và bù trừ thuế
        </button>
      )}
      {status === 'FILED' && isAdmin && (
        <div className="flex flex-wrap gap-1">
          <input className={ui.input} placeholder="Lý do huỷ chốt" aria-label="Lý do huỷ chốt" value={reason} onChange={(e) => setReason(e.target.value)} />
          <GuardButton disabled={pending} missing={[reason.length < 5 && 'lý do (ít nhất 5 ký tự)']} className={ui.danger} onClick={() => go(() => revokeVat(period, reason), () => 'Đã huỷ chốt, bút toán bù trừ đã đảo')}>Huỷ chốt</GuardButton>
        </div>
      )}
      {(msg || err) && <p className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>}
    </div>
  );
}
