'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { ackTaxFunding, addTaxAdjustment, runTaxFunding, voidTaxAdjustment } from './actions';

function useRun() {
  const [err, setErr] = useState<string>();
  const [msg, setMsg] = useState<string>();
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, ok?: (d: unknown) => string | void) =>
    start(async () => {
      setMsg(undefined);
      const r = await fn();
      setErr(r.error);
      if (!r.error) setMsg(ok?.(r.data) || undefined);
    });
  const note = (err || msg) && <span role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</span>;
  return { busy, go, note };
}

export function AdjustmentForm({ entityKey, fiscalYear }: { entityKey: string; fiscalYear: number }) {
  const blank = { kind: 'ADD_BACK' as 'ADD_BACK' | 'DEDUCT', amount: '', reason: '', ref: '' };
  const [f, setF] = useState(blank);
  const { busy, go, note } = useRun();
  return (
    <div className="space-y-2 rounded-lg border p-4 text-sm">
      <div className="font-medium">Thêm khoản điều chỉnh năm {fiscalYear}</div>
      <p className="text-xs text-muted-foreground">Cộng: chi phí không được trừ khác (phạt vi phạm hành chính, chi không có chứng từ hợp lệ, khấu hao vượt mức…). Trừ: thu nhập miễn thuế, lỗ năm trước được chuyển.</p>
      <div className="flex flex-wrap gap-2">
        <select className={cn(ui.input, 'w-40')} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'ADD_BACK' | 'DEDUCT' })} aria-label="Loại điều chỉnh">
          <option value="ADD_BACK">Cộng vào thu nhập</option>
          <option value="DEDUCT">Trừ khỏi thu nhập</option>
        </select>
        <input className={cn(ui.input, 'w-40')} inputMode="numeric" placeholder="Số tiền (đồng)" value={groupDigits(f.amount)} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/\D/g, '') })} aria-label="Số tiền" />
        <input className={cn(ui.input, 'w-40')} placeholder="Số chứng từ (tuỳ chọn)" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} aria-label="Số chứng từ" />
      </div>
      {f.amount && <p className="text-xs text-muted-foreground">{money(f.amount)} ₫</p>}
      <input className={ui.input} placeholder="Lý do, căn cứ (tối thiểu 10 ký tự)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} aria-label="Lý do" />
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy} missing={[!/^[1-9]\d*$/.test(f.amount) && 'số tiền', f.reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} onClick={() => go(() => addTaxAdjustment({ entityKey, fiscalYear, kind: f.kind, amount: f.amount, reason: f.reason.trim(), ref: f.ref.trim() || undefined }), () => { setF(blank); return 'Đã ghi'; })}>Ghi khoản điều chỉnh</GuardButton>
        {note}
      </div>
    </div>
  );
}

export function VoidAdjustment({ id, label }: { id: string; label: string }) {
  const ask = useConfirm();
  const { busy, go, note } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className="text-xs text-destructive underline" disabled={busy} onClick={async () => { const r = await ask({ action: 'tax.adjustment_void', subject: label }); if (r?.reason) go(() => voidTaxAdjustment(id, r.reason!)); }}>Huỷ</button>
      {note}
    </span>
  );
}

export function AckFunding({ id }: { id: string }) {
  const { busy, go, note } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => go(() => ackTaxFunding(id))}>Đã chuẩn bị tiền</button>
      {note}
    </span>
  );
}

export function RunFunding() {
  const { busy, go, note } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.ghost} disabled={busy} onClick={() => go(() => runTaxFunding(), (d) => `Đã kiểm tra: ${(d as { alerted?: number })?.alerted ?? 0} nhắc mới`)}>{busy ? 'Đang kiểm tra…' : 'Kiểm tra nhắc giữ tiền ngay'}</button>
      {note}
    </span>
  );
}
