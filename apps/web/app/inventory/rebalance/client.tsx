'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { accept, cancel, decline, propose } from './actions';

const num = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 3 });

/** Đề xuất nhận một phần hàng từ một kho cùng cụm (số lượng sửa được, không quá phần cho được) */
export function ProposeButton({ toPropertyId, warehouses, fromWarehouseId, fromName, itemId, unit, qty, max, reason }: {
  toPropertyId: string; warehouses: { id: string; name: string }[]; fromWarehouseId: string; fromName: string; itemId: string; unit: string; qty: number; max: number; reason: string;
}) {
  const [q, setQ] = useState(String(qty).replace('.', ','));
  const [wh, setWh] = useState(warehouses[0]?.id ?? '');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, start] = useTransition();
  const n = Number(q.replace(',', '.'));
  const valid = wh && n > 0 && n <= max + 1e-9;
  if (done) return <span className="text-xs text-success">Đã gửi đề xuất cho {fromName}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input inputMode="decimal" aria-label="Số lượng đề xuất" className={cn(ui.input, 'w-20 text-right', !valid && 'border-destructive')} value={q} onChange={(e) => setQ(e.target.value.replace(/[^\d,.]/g, ''))} />
      <span className="text-xs text-muted-foreground">{unit}</span>
      {warehouses.length > 1 && <select aria-label="Kho nhận" className={cn(ui.input, 'w-40')} value={wh} onChange={(e) => setWh(e.target.value)}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>}
      <GuardButton className={ui.small} disabled={busy} missing={[!valid]} onClick={() => start(async () => {
        const r = await propose({ toPropertyId, toWarehouseId: wh, fromWarehouseId, itemId, qty: String(n), reason });
        setErr(r.error ?? '');
        setDone(!r.error);
      })}>Đề xuất nhận</GuardButton>
      {!valid && <span className="text-xs text-destructive">Tối đa {num(max)}</span>}
      {err && <span className="block w-full text-xs text-destructive">{err}</span>}
    </span>
  );
}

export function DecideProposal({ id, subject, side }: { id: string; subject: string; side: 'OUT' | 'IN' }) {
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const [reason, setReason] = useState('');
  const [declining, setDeclining] = useState(false);
  const [busy, start] = useTransition();
  if (side === 'IN') {
    return (
      <span>
        <button className={ui.ghost} disabled={busy} onClick={() => start(async () => setErr((await cancel(id)).error ?? ''))}>Huỷ đề xuất</button>
        {err && <span className="block text-xs text-destructive">{err}</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button className={ui.small} disabled={busy} onClick={async () => {
        if (!(await ask({ action: 'iv.transfer_accept', subject, details: ['Lập phiếu chuyển kho (CK) ngay: trừ kho cơ sở mình, cộng kho cơ sở nhận theo giá bình quân', 'Lô có hạn dùng chuyển theo hạn sớm nhất, giữ nguyên số lô'] }))) return;
        start(async () => setErr((await accept(id)).error ?? ''));
      }}>Đồng ý chuyển</button>
      {declining ? (
        <>
          <input className={cn(ui.input, 'w-56')} aria-label="Lý do từ chối" placeholder="Lý do từ chối" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          <GuardButton className={ui.ghost} disabled={busy} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => start(async () => setErr((await decline(id, reason.trim())).error ?? ''))}>Gửi từ chối</GuardButton>
        </>
      ) : <button className={ui.ghost} onClick={() => setDeclining(true)}>Từ chối</button>}
      {err && <span className="block w-full text-xs text-destructive">{err}</span>}
    </span>
  );
}
