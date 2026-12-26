'use client';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { vnd } from '@/lib/api';
import { ui } from '@/lib/ui';
import { periodText } from '../../../allotment-labels';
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
      : await ask({ action: 'sm.allotment_settle', reversible: true, subject: `${subject}, ${periodText(row.period)}`, details: [`Quỹ ${row.contracted} phòng-đêm, đã dùng ${row.picked}, phải trả ${row.shortfall}`, BigInt(row.amount) > 0n ? `Chuyển ${vnd(row.amount)} ₫ sang công nợ đối tác` : 'Không phát sinh tiền, chỉ lưu biên bản'] });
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
