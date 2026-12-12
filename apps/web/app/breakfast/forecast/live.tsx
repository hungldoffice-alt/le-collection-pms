'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { useRealtime } from '@/lib/realtime';
import { ui } from '@/lib/ui';
import { runBreakfastForecast, socketTicket } from './actions';

/** Nghe dự báo mới (18:00 hằng ngày hoặc ai đó bấm tính lại) rồi tải lại màn hình */
export function ForecastLive({ propertyId, serviceDate, canRun }: { propertyId: string; serviceDate: string; canRun: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, start] = useTransition();
  useRealtime({
    rooms: [`property:${propertyId}`],
    ticket: socketTicket,
    onReconnect: () => router.refresh(),
    handlers: { 'breakfast.forecast': (e: { serviceDate: string; revision: number }) => { if (e.serviceDate === serviceDate) { setMsg({ ok: `Dự báo vừa cập nhật (lần ${e.revision})` }); router.refresh(); } } },
  });
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      {canRun && (
        <button className={ui.primary} disabled={busy} onClick={() => start(async () => { setMsg({}); const r = await runBreakfastForecast(propertyId, serviceDate); setMsg(r.error ? { error: r.error } : { ok: 'Đã tính lại và gửi bếp' }); router.refresh(); })}>
          {busy ? 'Đang tính…' : 'Tính lại và gửi bếp'}
        </button>
      )}
      {msg.ok && <span className="text-success">{msg.ok}</span>}
      {msg.error && <span className="text-destructive">{msg.error}</span>}
    </span>
  );
}
