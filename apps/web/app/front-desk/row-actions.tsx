'use client';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { checkOut } from '../reservations/actions';
import { requestInspection } from './actions';
import { useCheckIn, type ArrivalRoom } from '@/components/pms/check-in';

/** Nút nhận/trả phòng trên từng dòng. Trả phòng còn nợ thì API báo số dư: mở chi tiết để thu tiền. */
export function RowActions({ id, code, status, tab, rooms = [], inspect }: { id: string; code: string; status: string; tab: string; rooms?: ArrivalRoom[]; inspect?: { unchecked: string[]; requested: boolean } }) {
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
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
  const btn = cn(buttonVariants({ size: 'sm' }), 'h-11');
  const spin = pending && <Loader2 className="size-4 animate-spin" aria-hidden />;
  return (
    <div className="flex w-full flex-col items-end gap-1 sm:w-auto" aria-busy={pending}>
      <div className="flex gap-2">
        {tab === 'arrivals' && status === 'CONFIRMED' && can('FO.CHECKIN') && (
          st.ready || st.override ? (
            <button className={cn(btn, !st.ready && 'bg-brand-secondary hover:bg-brand-secondary/90')} disabled={pending} onClick={() => go(async () => (await ci.run(id, `Đặt phòng ${code}`, rooms)) ?? {})} aria-label={`Nhận phòng ${code}`}>
              {spin}{st.ready ? 'Nhận phòng' : 'Nhận phòng chưa sạch'}
            </button>
          ) : (
            <button className={btn} disabled aria-label={`Nhận phòng ${code}: ${st.blocked ? 'phòng hỏng hoặc tạm ngưng' : 'phòng chưa sạch'}`}>
              {st.blocked ? 'Cần đổi phòng' : 'Chờ phòng sạch'}
            </button>
          )
        )}
        {tab === 'departures' && status === 'CHECKED_IN' && can('FO.CHECKOUT') && inspect && inspect.unchecked.length > 0 && !inspect.requested && (
          <button className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-11')} disabled={pending} onClick={() => start(async () => { setErr(''); const r = await requestInspection(id); if (r.error) setErr(r.error); else setInfo(`Đã gọi buồng phòng kiểm phòng ${inspect.unchecked.join(', ')}`); })} aria-label={`Gọi buồng phòng kiểm phòng ${code}`}>Gọi kiểm phòng</button>
        )}
        {tab === 'departures' && status === 'CHECKED_IN' && can('FO.CHECKOUT') && (
          <button className={btn} disabled={pending} onClick={async () => { if (await ask({ action: 'fo.checkout', subject: `Đặt phòng ${code}`, details: ['Folio phải đã thanh toán đủ, nếu còn nợ hệ thống sẽ báo số dư.'] })) go(() => checkOut(id)); }} aria-label={`Trả phòng ${code}`}>{spin}Trả phòng</button>
        )}
        <Link className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-11')} href={`/reservations/${id}`}>Chi tiết</Link>
      </div>
      {tab === 'arrivals' && status === 'CONFIRMED' && can('FO.CHECKIN') && st.blocked && <p className="max-w-xs text-right text-xs text-muted-foreground">Phòng hỏng hoặc tạm ngưng: mở Chi tiết để đổi phòng.</p>}
      {info && !err && <p role="status" className="max-w-xs text-right text-xs text-success">{info}</p>}
      {err && (
        <p role="alert" className="max-w-xs text-right text-xs text-destructive">
          {err}. <Link className="underline" href={`/reservations/${id}`}>Mở chi tiết</Link>
        </p>
      )}
    </div>
  );
}
