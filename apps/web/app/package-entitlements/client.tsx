'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { redeemEntitlement, voidEntitlement } from './actions';

/** Ghi đã phục vụ (số phiếu spa / bill / chuyến xe) và huỷ lượt chưa dùng */
export function EntitlementActions({ id, subject, amount, canRedeem, canVoid }: { id: string; subject: string; amount: string; canRedeem: boolean; canVoid: boolean }) {
  const [ref, setRef] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, start] = useTransition();
  const ask = useConfirm();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, done: (d: unknown) => string) =>
    start(async () => {
      setErr('');
      setOk('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else setOk(done(r.data));
    });
  return (
    <div className="flex flex-col items-end gap-1">
      {canRedeem && (
        <div className="flex gap-1">
          <input className={cn(ui.input, 'w-36')} placeholder="Số phiếu, bill" value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Số phiếu đã phục vụ" />
          <GuardButton
            className={ui.small}
            disabled={busy} missing={[ref.trim().length < 2 && 'số tham chiếu (ít nhất 2 ký tự)']}
            onClick={async () => {
              if (await ask({ action: 'pos.package_redeem', subject, details: [`Phiếu ${ref.trim()}`, `Doanh thu ${money(amount)} (chưa thuế, phí phục vụ) chuyển sang cơ sở này trên sổ quản trị.`] }))
                go(() => redeemEntitlement(id, ref.trim()), (d) => `Đã ghi, chứng từ ${(d as { voucherNo?: string })?.voucherNo ?? ''}`);
            }}
          >Đã phục vụ</GuardButton>
        </div>
      )}
      {canVoid && (
        <button
          className="text-xs text-destructive underline disabled:opacity-50"
          disabled={busy}
          onClick={async () => {
            const r = await ask({ action: 'pos.package_void', subject, details: ['Lượt này không dùng được nữa; doanh thu ở lại cơ sở bán.'] });
            if (r?.reason) go(() => voidEntitlement(id, r.reason!), () => 'Đã huỷ lượt');
          }}
        >Huỷ lượt</button>
      )}
      {(err || ok) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || ok}</p>}
    </div>
  );
}
