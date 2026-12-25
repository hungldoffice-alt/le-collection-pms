'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { settleCard } from '../actions';

/** Nhập số ngân hàng thực báo có cho một khoản thẻ, ví: Nợ 1121 thực nhận, Nợ 6427 phí / Có 1388x. Khoản hoàn (số âm): xác nhận ngày ngân hàng trừ lại */
export function SettleForm({ id, gross, estimate, minDate }: { id: string; gross: string; estimate: string | null; minDate: string }) {
  const router = useRouter();
  const refund = gross.startsWith('-');
  const [open, setOpen] = useState(false);
  const [net, setNet] = useState(refund ? gross.slice(1) : estimate ? String(BigInt(gross) - BigInt(estimate)) : gross);
  const [date, setDate] = useState('');
  const [ref, setRef] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>{refund ? 'Đã trừ' : 'Đối soát'}</button>;
  const fee = refund ? 0n : /^\d+$/.test(net) ? BigInt(gross) - BigInt(net) : null;
  return (
    <div className="flex flex-wrap items-end justify-end gap-2">
      <label className="text-xs">{refund ? 'Ngân hàng trừ lại' : 'Ngân hàng báo có'}<input className={ui.input} readOnly={refund} inputMode="numeric" value={net} onChange={(e) => setNet(e.target.value.replace(/\D/g, ''))} /></label>
      <label className="text-xs">{refund ? 'Ngày trừ' : 'Ngày báo có'}<DateInput value={date} min={minDate} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="text-xs">Số sao kê<input className={ui.input} value={ref} onChange={(e) => setRef(e.target.value)} /></label>
      {!refund && <span className="text-xs text-muted-foreground">Phí {fee === null ? '—' : Number(fee).toLocaleString('vi-VN')}</span>}
      <GuardButton className={ui.small} disabled={busy || fee === null || fee < 0n} missing={[!date && 'ngày']} onClick={() => start(async () => {
        const r = await settleCard(id, { netSettled: net, settledOn: date, bankRef: ref.trim() || undefined });
        if (r.error) return setMsg(r.error);
        setOpen(false);
        router.refresh();
      })}>Ghi sổ</GuardButton>
      <button className={ui.small} onClick={() => setOpen(false)}>Thôi</button>
      {msg && <span role="alert" className="w-full text-right text-xs text-destructive">{msg}</span>}
    </div>
  );
}
