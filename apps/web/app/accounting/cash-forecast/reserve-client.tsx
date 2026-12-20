'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { setCashReserve } from '../actions';
import { groupDigits } from '@/lib/utils';

/** Mức tiền tối thiểu phải giữ của cơ sở (quản lý đặt) */
export function ReserveInput({ pid, value }: { pid: string; value: string | null }) {
  const router = useRouter();
  const [v, setV] = useState(value ?? '');
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input className={`${ui.input} w-36`} inputMode="numeric" placeholder="chưa đặt" value={groupDigits(v)} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} aria-label="Mức tiền tối thiểu" />
      <button className={ui.small} disabled={busy || v === (value ?? '')} onClick={() => start(async () => { const r = await setCashReserve(pid, v || null); setMsg(r.error ?? 'Đã lưu'); if (!r.error) router.refresh(); })}>Lưu</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
