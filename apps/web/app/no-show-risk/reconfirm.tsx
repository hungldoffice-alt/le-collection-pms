'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { reconfirm, scanRisk } from './actions';

/** Ghi kết quả gọi xác nhận lại: khách xác nhận (không đổi lại được) hoặc không liên lạc được (ghi đã gọi / nhắn kênh nào) */
export function ReconfirmButtons({ id, status }: { id: string; status: string | null }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (status === 'CONFIRMED') return <span className="text-xs text-success">Khách đã xác nhận lại</span>;
  const go = (outcome: 'CONFIRMED' | 'NO_RESPONSE') => start(async () => {
    const r = await reconfirm(id, outcome, note.trim() || undefined);
    setErr(r.error ?? '');
    if (!r.error) { setOpen(false); setNote(''); }
  });
  return (
    <div className="space-y-1">
      {status === 'PENDING' && <span className="block text-xs text-destructive">Cần gọi xác nhận lại</span>}
      {status === 'NO_RESPONSE' && <span className="block text-xs text-warning">Đã gọi, chưa liên lạc được</span>}
      {!open ? (
        <button className={ui.small} onClick={() => setOpen(true)}>Ghi kết quả gọi</button>
      ) : (
        <div className="space-y-1">
          <input aria-label="Ghi chú cuộc gọi" className={cn(ui.input, 'min-w-56')} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Gọi lúc nào, qua kênh nào…" />
          <div className="flex flex-wrap gap-1">
            <button className={ui.small} disabled={pending} onClick={() => go('CONFIRMED')}>Khách xác nhận đến</button>
            <GuardButton className={ui.small} disabled={pending} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => go('NO_RESPONSE')}>Không liên lạc được</GuardButton>
          </div>
        </div>
      )}
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
    </div>
  );
}

export function RiskScanButton({ pid }: { pid: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={ui.small} disabled={pending} onClick={() => start(async () => setMsg((await scanRisk(pid)).error ?? 'Đã quét: khách rủi ro cao sắp đến được đưa vào danh sách cần gọi'))}>Quét khách cần gọi</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
