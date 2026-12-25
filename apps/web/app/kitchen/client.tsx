'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { KitchenTicket } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { COURSE_SHORT, STATION_VI } from '../fnb/labels';
import { useConfirm } from '@/components/pms/confirm';
import { clearLeftover, ticketDone } from './actions';

/** Làm mới màn hình bếp định kỳ (không cần bấm) */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

// Giờ máy chủ và máy bếp lệch nhau qua mốc phút làm React báo lỗi #418 (lệch nội dung khi hydrate): chỉ tính phút sau khi trang chạy trên máy
function useMinutes(since: string) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now === null ? 0 : Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000));
}

export function TicketCard({ t }: { t: KitchenTicket }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const min = useMinutes(t.createdAt);
  const late = min >= 20;
  return (
    <div className={cn('flex flex-col rounded-lg border-2 bg-card p-3', late ? 'border-destructive' : min >= 10 ? 'border-warning' : 'border-border')}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-lg font-semibold">{t.table ? `Bàn ${t.table}` : t.guestName ?? t.number}</div>
        <div className={cn('tabular-nums text-sm', late ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{min} phút</div>
      </div>
      <div className="text-xs text-muted-foreground">{STATION_VI[t.station] ?? t.station}{t.course ? ` · ${COURSE_SHORT[t.course]}` : ''} · {t.outlet} · {t.covers} khách · {t.number}</div>
      <ul className="my-2 flex-1 space-y-1">
        {t.items.map((i) => (
          <li key={i.id} className={cn('text-base', i.voided && 'text-muted-foreground line-through')}>
            <span className="mr-2 font-semibold tabular-nums">{i.quantity}×</span>{i.name}
            {i.note && <div className="pl-7 text-sm text-warning">{i.note}</div>}
            {i.voided && <span className="ml-2 text-xs no-underline">(đã huỷ)</span>}
          </li>
        ))}
      </ul>
      <button disabled={pending} className={cn(ui.primary, 'w-full')} onClick={() => start(async () => { const r = await ticketDone(t.id, true, `phiếu ${t.table ? `bàn ${t.table}` : t.number}`); if (r.error) setErr(r.error); })}>Xong</button>
      {err && <p className="mt-1 text-xs text-destructive">{err}</p>}
    </div>
  );
}

/** Phiếu sót (bill đã thanh toán quá một giờ): tách khỏi việc đang làm, dọn một lần cho cả cơ sở. */
export function Leftover({ propertyId, tickets }: { propertyId: string; tickets: KitchenTicket[] }) {
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  return (
    <details className="rounded-lg border border-border bg-card p-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm">
        <span><b className="font-semibold">{tickets.length} phiếu cũ</b> của hoá đơn đã thanh toán, chưa bấm Xong</span>
      </summary>
      <div className="mt-3 space-y-3">
        <button
          disabled={pending}
          className={ui.ghost}
          onClick={async () => {
            if (!(await ask({ action: 'fnb.kitchen_clear', details: ['Dọn mọi phiếu cũ của cơ sở này, ở tất cả khu bếp và điểm bán.', 'Không đổi hoá đơn hay tồn kho.'], confirmLabel: 'Dọn phiếu cũ' }))) return;
            start(async () => { const r = await clearLeftover(propertyId); setErr(r.error ?? ''); });
          }}
        >
          Dọn phiếu cũ
        </button>
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">
          {tickets.map((t) => <TicketCard key={t.id} t={t} />)}
        </div>
      </div>
    </details>
  );
}
