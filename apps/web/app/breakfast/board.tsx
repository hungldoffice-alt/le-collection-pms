'use client';
import Link from 'next/link';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { BreakfastList } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { useConfirm } from '@/components/pms/confirm';
import { breakfastCheck, breakfastUncheck } from './actions';

type Row = BreakfastList['rows'][number];
const vnd = (v: string) => `${Number(v).toLocaleString('vi-VN')} ₫`;
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

export function BreakfastBoard({ list, yesterday }: { list: BreakfastList; yesterday: string }) {
  const [q, setQ] = useState('');
  const [hideDone, setHideDone] = useState(false);
  const rows = useMemo(() => {
    const f = fold(q.trim());
    return list.rows.filter((r) => (!f || r.rooms.some((n) => fold(n).includes(f)) || fold(r.guest).includes(f) || fold(r.code).includes(f)) && (!hideDone || r.served.adults + r.served.children < r.entitled.adults + r.entitled.children));
  }, [list.rows, q, hideDone]);
  const t = list.totals;
  const isToday = list.date === list.businessDate;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(ui.input, 'w-48')} placeholder="Số phòng, tên khách" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm phòng" autoFocus />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />Ẩn phòng đã ăn đủ</label>
        <span className="ml-auto text-sm text-muted-foreground">
          {t.rooms} phòng · tiêu chuẩn {t.entitled} suất · đã phục vụ {t.served}{t.extra ? ` (thêm ${t.extra})` : ''}
        </span>
        <Link className={ui.small} href={`/breakfast?property=${list.propertyId}${isToday ? `&date=${yesterday}` : ''}`}>{isToday ? 'Xem sáng hôm qua' : 'Về sáng nay'}</Link>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">{list.rows.length ? 'Không có phòng khớp.' : 'Sáng nay chưa có khách lưu trú nào ăn sáng.'}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => <RoomCard key={`${r.reservationId}:${r.checks.length}`} r={r} propertyId={list.propertyId} date={list.date} />)}
        </ul>
      )}
    </div>
  );
}

function RoomCard({ r, propertyId, date }: { r: Row; propertyId: string; date: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const left = { adults: Math.max(0, r.entitled.adults - r.served.adults), children: Math.max(0, r.entitled.children - r.served.children) };
  const [f, setF] = useState({ adults: String(left.adults || (r.included ? 0 : 1)), children: String(left.children), price: '' });
  const total = r.entitled.adults + r.entitled.children;
  const served = r.served.adults + r.served.children;
  const want = { adults: Number(f.adults || 0), children: Number(f.children || 0) };
  const over = !r.included || want.adults > left.adults || want.children > left.children + (left.adults - Math.min(want.adults, left.adults));
  const act = (fn: () => Promise<{ error?: string }>) => start(async () => { setErr(''); const x = await fn(); if (x.error) return setErr(x.error); router.refresh(); });
  return (
    <li className={cn('space-y-3 rounded-xl border bg-card p-4', total > 0 && served >= total && 'opacity-70')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-display text-2xl font-semibold tabular-nums">{r.rooms.join(', ')}</div>
          <div className="truncate text-sm text-muted-foreground">{r.guest} · {r.code}</div>
        </div>
        <div className="text-right text-sm">
          {r.included ? (
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', served >= total ? 'bg-muted' : 'bg-primary/10 text-primary')}>{served}/{total} suất</span>
          ) : (
            <Badge variant="warning" className="whitespace-nowrap">Chỉ phòng</Badge>
          )}
          {r.departing && <div className="mt-1 text-xs text-muted-foreground">Trả phòng hôm nay</div>}
        </div>
      </div>
      {r.included && <p className="text-xs text-muted-foreground">Tiêu chuẩn {r.entitled.adults} người lớn{r.entitled.children ? `, ${r.entitled.children} trẻ em` : ''} ({r.ratePlan})</p>}
      {r.checks.length > 0 && (
        <ul className="space-y-1 text-xs">
          {r.checks.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2 py-1">
              <span>
                {new Date(c.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })} · {c.adults} NL{c.children ? ` ${c.children} TE` : ''}
                {c.extraAdults + c.extraChildren > 0 && <> · thêm {c.extraAdults + c.extraChildren}, {vnd(c.extraAmount)} vào phòng</>}
              </span>
              {Number(c.extraAmount) === 0 && (
                <button
                  className="min-h-11 rounded-md px-2 text-sm underline hover:bg-muted disabled:opacity-50"
                  disabled={pending}
                  aria-label={`Bỏ lượt ăn sáng ${new Date(c.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })} của phòng ${r.rooms.join(', ')}`}
                  onClick={async () => {
                    if (await ask({ action: 'fnb.breakfast_uncheck', subject: `Phòng ${r.rooms.join(', ')} · ${r.guest}`, details: [`${c.adults} người lớn${c.children ? `, ${c.children} trẻ em` : ''} lúc ${new Date(c.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}`], confirmLabel: 'Bỏ lượt ăn' })) act(() => breakfastUncheck(c.id));
                  }}
                >
                  Bỏ
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-20 text-xs text-muted-foreground">Người lớn<input inputMode="numeric" className={ui.input} value={f.adults} onChange={(e) => setF({ ...f, adults: e.target.value.replace(/\D/g, '') })} /></label>
        <label className="w-20 text-xs text-muted-foreground">Trẻ em<input inputMode="numeric" className={ui.input} value={f.children} onChange={(e) => setF({ ...f, children: e.target.value.replace(/\D/g, '') })} /></label>
        {over && <label className="w-28 text-xs text-muted-foreground">Giá/suất thêm<input inputMode="numeric" className={ui.input} placeholder={r.included ? "Theo gói" : "VND"} value={groupDigits(f.price)} onChange={(e) => setF({ ...f, price: e.target.value.replace(/\D/g, '') })} /></label>}
        <button
          className={cn(ui.primary, 'flex-1')}
          disabled={pending || want.adults + want.children === 0}
          onClick={() => act(() => breakfastCheck(propertyId, { reservationId: r.reservationId, date, adults: want.adults, children: want.children, ...(f.price ? { extraPrice: f.price } : {}) }))}
        >{over ? 'Phục vụ, tính thêm vào phòng' : 'Phục vụ'}</button>
      </div>
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
    </li>
  );
}
