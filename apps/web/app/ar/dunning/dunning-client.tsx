'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { endOverride, overrideHold, runDunning } from './actions';

function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, ok: (d: unknown) => string) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok: ok(r.data) }); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}

export function RunDunning() {
  const { busy, go, node } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => go(runDunning, (d) => { const r = d as { sent: number; skipped: number; failed: number; held: number; released: number; busy?: boolean }; return r.busy ? 'Lượt nhắc khác đang chạy, thử lại sau ít phút' : `Đã gửi ${r.sent} thư, bỏ qua ${r.skipped}, lỗi ${r.failed}; khoá mới ${r.held}, gỡ khoá ${r.released}`; })}>Chạy nhắc nợ ngay</button>
      {node}
    </div>
  );
}

export function OverrideForm({ agentId, agent, active }: { agentId: string; agent: string; active: boolean }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [until, setUntil] = useState('');
  const [reason, setReason] = useState('');
  if (active) return <div className="space-y-1"><button className={ui.small} disabled={busy} onClick={() => go(() => endOverride(agentId), () => 'Đã huỷ cho vượt')}>Huỷ cho vượt</button>{node}</div>;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">Cho vượt đến<DateInput name="until" value={until} onChange={(e) => setUntil(e.target.value)} className={cn(ui.input, 'mt-1 w-36')} /></label>
        <input className={cn(ui.input, 'w-64')} placeholder="Lý do (ít nhất 10 ký tự)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Lý do cho vượt" />
        <GuardButton className={ui.small} disabled={busy || !until} missing={[reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} onClick={async () => { if (await ask({ action: 'ar.credit_override', subject: agent, details: ['Được chuyển thêm công nợ và nhận đặt phòng trả sau đến hết ngày đã chọn', `Lý do: ${reason}`] })) go(() => overrideHold(agentId, until, reason), () => 'Đã cho vượt khoá tín dụng'); }}>Cho vượt</GuardButton>
      </div>
      {node}
    </div>
  );
}
