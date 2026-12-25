'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { accrueLeases, refundLeaseDeposit, updateLeaseTerms } from './actions';
import { StepRows, stepsBody } from './forms';

type Terms = { id: string; rentFreeUntil: string | null; stepSchedule: { afterMonths: number; increaseBp: number }[]; revenueShareBp: number; revenueShareThreshold: string; isActive: boolean; depositHeld: string; depositRefundedOn: string | null };

function useRun() {
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string }>, after?: () => void) => start(async () => { setOk(false); const r = await fn(); setErr(r.error); setOk(!r.error); if (!r.error) after?.(); });
  return { err, ok, busy, run };
}

/** Phase 127: sửa điều khoản tính tiền thuê theo phụ lục; tháng đã trích giữ nguyên */
export function LeaseActions({ l, canEdit }: { l: Terms; canEdit: boolean }) {
  const [mode, setMode] = useState<'' | 'terms' | 'refund'>('');
  const [rentFree, setRentFree] = useState(l.rentFreeUntil ?? '');
  const [steps, setSteps] = useState(l.stepSchedule.map((s) => ({ months: String(s.afterMonths), pct: String(s.increaseBp / 100) })));
  const [share, setShare] = useState(l.revenueShareBp ? String(l.revenueShareBp / 100) : '');
  const [threshold, setThreshold] = useState(l.revenueShareThreshold === '0' ? '' : l.revenueShareThreshold);
  const [active, setActive] = useState(l.isActive);
  const [reason, setReason] = useState('');
  const [refundOn, setRefundOn] = useState('');
  const [refundAmt, setRefundAmt] = useState(l.depositHeld === '0' ? '' : l.depositHeld);
  const x = useRun();
  if (!canEdit) return null;
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        <button className={ui.small} onClick={() => setMode(mode === 'terms' ? '' : 'terms')}>Sửa điều khoản</button>
        {!l.depositRefundedOn && l.depositHeld !== '0' && <button className={ui.small} onClick={() => setMode(mode === 'refund' ? '' : 'refund')}>Ghi hoàn cọc</button>}
        {x.ok && <span className="text-xs text-success">Đã lưu</span>}
        {x.err && <span className="text-xs text-destructive">{x.err}</span>}
      </div>
      {mode === 'terms' && (
        <div className="grid gap-2 rounded-md bg-muted p-3 sm:grid-cols-2">
          <label className="text-xs">Miễn tiền thuê đến<DateInput className={ui.input} value={rentFree} onChange={(e) => setRentFree(e.target.value)} /></label>
          <label className="text-xs">% doanh thu trả thêm<input className={ui.input} inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} /></label>
          <label className="text-xs">Doanh thu tháng miễn tính %<MoneyInput value={threshold} onValueChange={setThreshold} /></label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Hợp đồng còn hiệu lực</label>
          <div className="sm:col-span-2"><StepRows rows={steps} onChange={setSteps} /></div>
          <input className={cn(ui.input, 'sm:col-span-2')} placeholder="Lý do (số phụ lục, ngày ký...)" aria-label="Lý do (số phụ lục, ngày ký...)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <GuardButton className={ui.primary} disabled={x.busy} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => x.run(() => updateLeaseTerms(l.id, {
            rentFreeUntil: rentFree || null,
            stepSchedule: stepsBody(steps),
            revenueShareBp: share ? Math.round(Number(share.replace(',', '.')) * 100) : 0,
            revenueShareThreshold: threshold || '0',
            isActive: active,
            reason: reason.trim(),
          }), () => setMode(''))}>Lưu điều khoản</GuardButton>
        </div>
      )}
      {mode === 'refund' && (
        <div className="flex flex-wrap items-end gap-2 rounded-md bg-muted p-3">
          <label className="text-xs">Ngày hoàn<DateInput className={ui.input} value={refundOn} onChange={(e) => setRefundOn(e.target.value)} /></label>
          <label className="text-xs">Số tiền hoàn<MoneyInput value={refundAmt} onValueChange={setRefundAmt} className="w-40" /></label>
          <GuardButton className={ui.primary} disabled={x.busy} missing={[!refundOn && 'ngày hoàn', !refundAmt && 'số tiền hoàn']} onClick={() => x.run(() => refundLeaseDeposit(l.id, { refundedOn: refundOn, amount: refundAmt }), () => setMode(''))}>Ghi hoàn cọc</GuardButton>
        </div>
      )}
    </div>
  );
}

/** Phase 127: trích trước tiền thuê tháng đã kết thúc cho mọi hợp đồng của cơ sở */
export function AccrueButton({ pid, month, blocked }: { pid: string; month: string; /** Câu nói rõ vì sao chưa trích trước được */ blocked?: string | false }) {
  const x = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <GuardButton className={ui.primary} disabled={x.busy} blocked={blocked} onClick={() => x.run(() => accrueLeases(pid, month))}>{x.busy ? 'Đang ghi…' : 'Trích trước tháng này'}</GuardButton>
      {x.ok && <span className="text-xs text-success">Đã ghi sổ</span>}
      {x.err && <span className="text-xs text-destructive">{x.err}</span>}
    </span>
  );
}
