'use client';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { GuardButton } from '@/components/pms/guard-button';
import { vnd } from '@/lib/api';
import { ui } from '@/lib/ui';
import { periodText } from '../../../allotment-labels';
import { updateAgent } from '../../../actions';
import { settlePeriod, voidSettlement } from './actions';
import type { PeriodRow } from './types';

/** Chốt / huỷ chốt một kỳ. Gửi kèm số tiền đang thấy: máy chủ tính lại khác thì từ chối. */
export function PeriodAction({ id, subject, row }: { id: string; subject: string; row: PeriodRow }) {
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const settled = row.settled;
  const go = async () => {
    setErr('');
    const ok = settled
      ? await ask({ action: 'sm.allotment_void', subject: `${subject}, ${periodText(row.period)}`, details: [settled.arInvoiceNo ? `Đảo hoá đơn công nợ ${settled.arInvoiceNo}, ${vnd(settled.amount)} ₫, ghi vào ngày kinh doanh hôm nay` : 'Biên bản này không có công nợ'] })
      : await ask({ action: 'sm.allotment_settle', reversible: true, subject: `${subject}, ${periodText(row.period)}`, details: [`Quỹ ${row.contracted} phòng-đêm, đã dùng ${row.picked}, phải trả ${row.shortfall}`, BigInt(row.amount) > 0n ? `Chuyển ${vnd(row.amount)} ₫ (đã gồm VAT) sang công nợ đối tác, kế toán xuất hoá đơn cho đối tác` : 'Không phát sinh tiền, chỉ lưu biên bản'] });
    if (!ok) return;
    start(async () => {
      const r = settled ? await voidSettlement(id, settled.id, row.period, ok.reason ?? '') : await settlePeriod(id, { period: row.period, expectedAmount: row.amount, note: ok.reason });
      if (r.error) setErr(r.error);
    });
  };
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button className={ui.small} disabled={pending} onClick={() => void go()}>{settled ? 'Huỷ chốt' : 'Chốt kỳ'}</button>
      {err && <span role="alert" className="max-w-xs whitespace-normal text-left text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Đối tác thiếu mã số thuế hoặc địa chỉ thì chưa xuất được hoá đơn, nên chưa chốt được kỳ có tiền */
export function BuyerInfo({ agent, canEdit }: { agent: { id: string; name: string; taxCode: string | null; address: string | null }; canEdit: boolean }) {
  const [f, setF] = useState({ taxCode: agent.taxCode ?? '', address: agent.address ?? '' });
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setErr('');
      const r = await updateAgent(agent.id, { taxCode: f.taxCode.trim(), address: f.address.trim() });
      if (r.error) setErr(r.error);
    });
  return (
    <div role="status" className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <p className="font-medium">Cần mã số thuế và địa chỉ của {agent.name} để chốt kỳ và xuất hoá đơn</p>
      {canEdit ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="w-44 text-xs">Mã số thuế<input className={ui.input} inputMode="numeric" value={f.taxCode} onChange={(e) => setF({ ...f, taxCode: e.target.value })} /></label>
          <label className="min-w-60 flex-1 text-xs">Địa chỉ trên hoá đơn<input className={ui.input} maxLength={250} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
          <GuardButton className={ui.primary} disabled={pending} missing={[!f.taxCode.trim() && 'mã số thuế', !f.address.trim() && 'địa chỉ']} onClick={save}>Lưu</GuardButton>
        </div>
      ) : <p>Nhờ bộ phận kinh doanh hoặc quản lý nhập.</p>}
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
    </div>
  );
}
