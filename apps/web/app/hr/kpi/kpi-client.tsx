'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { freezeKpi, voidKpi } from './actions';

export function FreezeButton({ pid, month, label, count }: { pid: string; month: string; label: string; count: number }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <GuardButton className={ui.small} disabled={busy} blocked={(count === 0 && 'Chưa chọn mục nào.')} onClick={async () => {
        if (!(await ask({ action: 'hr.kpi_freeze', subject: `Tháng ${label}`, details: [`${count} bảng KPI chưa chốt sẽ được lưu cố định`, 'Đã chốt thì không sửa số; tính lại phải huỷ chốt (quản lý) rồi chốt lại'] }))) return;
        start(async () => { const r = await freezeKpi(pid, month); const d = r.data as { created?: number } | undefined; setMsg(r.error ? { err: r.error } : { ok: `Đã chốt ${d?.created ?? 0} bảng` }); });
      }}>Chốt KPI tháng {label}</GuardButton>
      {msg.err && <span role="alert" className="text-sm text-destructive">{msg.err}</span>}
      {msg.ok && <span className="text-sm text-success">{msg.ok}</span>}
    </span>
  );
}

export function VoidButton({ id }: { id: string }) {
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  if (!open) return <button className="text-xs text-muted-foreground underline underline-offset-4" onClick={() => setOpen(true)}>Huỷ chốt</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input className="h-8 w-48 rounded-md border px-2 text-xs" placeholder="Lý do (ít nhất 10 ký tự)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Lý do huỷ chốt" />
      <GuardButton className="text-xs underline" disabled={busy} missing={[reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} onClick={() => start(async () => { const r = await voidKpi(id, reason); if (r.error) setErr(r.error); })}>Xác nhận</GuardButton>
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
