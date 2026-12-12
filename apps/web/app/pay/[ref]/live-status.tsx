'use client';
import { useState } from 'react';
import { useRealtime } from '@/lib/realtime';
import { cn } from '@/lib/utils';

type State = { status: string; received: string; amount: string; expired?: boolean };

/** Nghe sự kiện payment.received qua WebSocket: chuyển sang "Đã nhận tiền" ngay khi ngân hàng báo về. */
export function LiveStatus({ paymentRef, initial }: { paymentRef: string; initial: State }) {
  const [s, setS] = useState<State>(initial);
  useRealtime({ rooms: [`pay:${paymentRef}`], handlers: { 'payment.received': (e: State) => setS((old) => ({ ...old, ...e })) } });

  const vnd = (x: string) => Number(x).toLocaleString('vi-VN');
  const view =
    s.status === 'PAID' ? { cls: 'bg-success/5 text-success border-success/30', text: `Đã nhận ${vnd(s.received)} ₫. Cảm ơn quý khách!` }
    : s.status === 'PARTIAL' ? { cls: 'bg-warning/5 text-warning border-warning/30', text: `Đã nhận ${vnd(s.received)} ₫, còn thiếu ${vnd(String(BigInt(s.amount) - BigInt(s.received)))} ₫` }
    : s.status === 'CANCELLED' ? { cls: 'bg-muted text-muted-foreground border-border', text: 'Mã này đã huỷ' }
    : s.expired ? { cls: 'bg-muted text-muted-foreground border-border', text: 'Mã đã quá hạn, vẫn ghi nhận nếu chuyển đúng nội dung' }
    : { cls: 'bg-info/5 text-info border-info/30', text: 'Đang chờ chuyển khoản…' };
  return <div className={cn('rounded-lg border p-3 text-sm font-medium', view.cls)}>{view.text}</div>;
}
