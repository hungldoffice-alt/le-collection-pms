'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { prearrivalLink, reviewPrearrival } from './actions';

/** Sao chép liên kết nhận phòng trước để gửi tay cho khách */
export function CopyLink({ reservationId, label = 'Lấy liên kết' }: { reservationId: string; label?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={pending} onClick={() => start(async () => {
        const r = await prearrivalLink(reservationId);
        if (r.error || !r.data) return setMsg(r.error ?? 'Lỗi');
        try {
          await navigator.clipboard.writeText(r.data.url);
          setMsg('Đã chép liên kết');
        } catch {
          setMsg(r.data.url);
        }
      })}>{label}</button>
      {msg && <span className="max-w-[16rem] break-all text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

export function ReviewButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={pending} onClick={() => start(async () => setMsg((await reviewPrearrival(id)).error ?? ''))}>Đã xem</button>
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </span>
  );
}
