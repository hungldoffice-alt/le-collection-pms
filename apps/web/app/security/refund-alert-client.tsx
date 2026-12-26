'use client';
import { useState, useTransition } from 'react';
import { GuardButton } from '@/components/pms/guard-button';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { groupDigits } from '@/lib/utils';
import { setRefundAlert, type RefundAlert } from './actions';

const digits = (v: string) => v.replace(/\D/g, '').replace(/^0+/, '');

/** Mức cảnh báo hoàn tiền của một cơ sở; chỉ quản trị sửa, để trống là tắt */
export function RefundAlertRow({ p, admin }: { p: RefundAlert; admin: boolean }) {
  const [one, setOne] = useState(p.singleLimit ?? '');
  const [sum, setSum] = useState(p.shiftLimit ?? '');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  const dirty = one !== (p.singleLimit ?? '') || sum !== (p.shiftLimit ?? '');
  const now = [p.singleLimit && `một khoản từ ${money(p.singleLimit)} ₫`, p.shiftLimit && `tổng trong ca từ ${money(p.shiftLimit)} ₫`].filter(Boolean).join(', ');
  return (
    <li className="space-y-1 py-2" data-testid={`refund-alert-${p.id}`}>
      <div className="flex flex-wrap items-baseline gap-2"><span className="font-medium">{p.name}</span><span className="text-xs text-muted-foreground">{now || 'đang tắt'}</span></div>
      {admin && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-40 flex-1 text-xs text-muted-foreground">Một khoản hoàn từ (₫)<input className={ui.input} inputMode="numeric" placeholder="Để trống là tắt" value={groupDigits(one)} onChange={(e) => setOne(digits(e.target.value))} /></label>
          <label className="min-w-40 flex-1 text-xs text-muted-foreground">Tổng hoàn trong ca từ (₫)<input className={ui.input} inputMode="numeric" placeholder="Để trống là tắt" value={groupDigits(sum)} onChange={(e) => setSum(digits(e.target.value))} /></label>
          {dirty && <label className="min-w-48 flex-1 text-xs text-muted-foreground">Lý do<input className={ui.input} placeholder="Ít nhất 10 ký tự" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
          <GuardButton className={ui.small} disabled={busy} missing={[dirty && reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} blocked={!dirty && 'Chưa có thay đổi nào để lưu.'} onClick={() => start(async () => { setErr(''); const r = await setRefundAlert(p.id, one || null, sum || null, reason.trim()); if (r.error) return setErr(r.error); setReason(''); })}>Lưu</GuardButton>
        </div>
      )}
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
    </li>
  );
}
