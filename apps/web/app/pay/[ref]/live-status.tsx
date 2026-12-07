'use client';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { API_ORIGIN } from '@/lib/api';
import { cn } from '@/lib/utils';

type State = { status: string; received: string; amount: string; expired?: boolean };

/** Nghe sự kiện payment.received qua WebSocket: chuyển sang "Đã nhận tiền" ngay khi ngân hàng báo về. */
export function LiveStatus({ paymentRef, initial }: { paymentRef: string; initial: State }) {
  const [s, setS] = useState<State>(initial);
  useEffect(() => {
    const sock = io(`${API_ORIGIN}/realtime`, { transports: ['websocket'] });
    sock.on('connect', () => sock.emit('subscribe', { rooms: [`pay:${paymentRef}`] }));
    sock.on('payment.received', (e: State) => setS((old) => ({ ...old, ...e })));
    return () => {
      sock.close();
    };
  }, [paymentRef]);

  const vnd = (x: string) => Number(x).toLocaleString('vi-VN');
  const view =
    s.status === 'PAID' ? { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', text: `Đã nhận ${vnd(s.received)} ₫. Cảm ơn quý khách!` }
    : s.status === 'PARTIAL' ? { cls: 'bg-amber-50 text-amber-800 border-amber-200', text: `Đã nhận ${vnd(s.received)} ₫, còn thiếu ${vnd(String(BigInt(s.amount) - BigInt(s.received)))} ₫` }
    : s.status === 'CANCELLED' ? { cls: 'bg-muted text-muted-foreground border-border', text: 'Mã này đã huỷ' }
    : s.expired ? { cls: 'bg-muted text-muted-foreground border-border', text: 'Mã đã quá hạn, vẫn ghi nhận nếu chuyển đúng nội dung' }
    : { cls: 'bg-sky-50 text-sky-800 border-sky-200', text: 'Đang chờ chuyển khoản…' };
  return <div className={cn('rounded-lg border p-3 text-sm font-medium', view.cls)}>{view.text}</div>;
}
