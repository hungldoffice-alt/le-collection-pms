'use client';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { checkOut } from '../reservations/actions';
import { requestInspection, requestRushClean } from './actions';
import { useCheckIn, type ArrivalRoom } from '@/components/pms/check-in';

const WAITING = ['DIRTY', 'CLEANING'];

/**
 * Nút thao tác trên từng dòng (ô thứ ba của lưới dòng khách). Điện thoại: một nút nằm cạnh tên khách, từ hai nút thì xuống hàng riêng.
 * Phòng chưa sạch thì có việc để làm (báo dọn gấp, đổi phòng) thay cho nút bị khoá.
 * Trả phòng còn nợ thì API báo số dư: mở chi tiết để thu tiền.
 */
export function RowActions({ id, code, status, tab, rooms = [], inspect }: { id: string; code: string; status: string; tab: string; rooms?: (ArrivalRoom & { rushRequestedAt?: string | null })[]; inspect?: { unchecked: string[]; requested: boolean } }) {
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const ask = useConfirm();
  const can = useCan();
  const ci = useCheckIn();
  const st = ci.state(rooms);
  const go = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      setErr('');
      const r = await fn();
      if (r.error) setErr(r.error);
    });
  const main = cn(buttonVariants({ size: 'sm' }), 'flex-1 sm:flex-none');
  const side = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'flex-1 sm:flex-none');
  const spin = pending && <Loader2 className="size-4 animate-spin" aria-hidden />;
  const buttons: React.ReactNode[] = [];

  if (tab === 'arrivals' && status === 'CONFIRMED' && can('FO.CHECKIN')) {
    if (st.blocked) buttons.push(<Link key="move" className={side} href={`/reservations/${id}`} aria-label={`Đổi phòng ${code}: phòng hỏng hoặc tạm ngưng`}>Đổi phòng</Link>);
    else if (rooms.some((r) => WAITING.includes(r.hkStatus) && !r.rushRequestedAt)) buttons.push(<button key="rush" className={side} disabled={pending} onClick={() => go(() => requestRushClean(id))} aria-label={`Báo dọn gấp ${code}`}>{spin}Báo dọn gấp</button>);
    if (st.ready || st.override) {
      buttons.push(
        <button key="in" className={cn(main, !st.ready && 'bg-brand-secondary hover:bg-brand-secondary/90')} disabled={pending} onClick={() => go(async () => (await ci.run(id, `Đặt phòng ${code}`, rooms)) ?? {})} aria-label={`Nhận phòng ${code}`}>
          {spin}{st.ready ? 'Nhận phòng' : 'Nhận phòng chưa sạch'}
        </button>,
      );
    }
  }
  if (tab === 'departures' && status === 'CHECKED_IN' && can('FO.CHECKOUT')) {
    if (inspect && inspect.unchecked.length > 0 && !inspect.requested) buttons.push(<button key="inspect" className={side} disabled={pending} onClick={() => go(() => requestInspection(id))} aria-label={`Gọi buồng phòng kiểm phòng ${code}`}>Gọi kiểm phòng</button>);
    buttons.push(<button key="out" className={main} disabled={pending} onClick={async () => { if (await ask({ action: 'fo.checkout', subject: `Đặt phòng ${code}`, details: ['Folio phải đã thanh toán đủ, nếu còn nợ hệ thống sẽ báo số dư.'] })) go(() => checkOut(id)); }} aria-label={`Trả phòng ${code}`}>{spin}Trả phòng</button>);
  }

  return (
    <>
      {buttons.length > 0 && (
        <div className={cn('relative z-10 flex gap-2 sm:col-span-1 sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:self-center', buttons.length === 1 ? 'col-start-3 row-start-1 self-start' : 'col-span-full max-sm:mt-1.5')}>{buttons}</div>
      )}
      {err && (
        <p role="alert" className="relative z-10 col-span-full text-right text-xs text-destructive">
          {err}. <Link className="underline" href={`/reservations/${id}`}>Mở chi tiết</Link>
        </p>
      )}
    </>
  );
}
