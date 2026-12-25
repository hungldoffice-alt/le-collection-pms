'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import type { BreakfastList } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { useConfirm } from '@/components/pms/confirm';
import { breakfastCheck, breakfastUncheck } from './actions';

type Row = BreakfastList['rows'][number];
const vnd = (v: string | number) => `${Number(v).toLocaleString('vi-VN')} ₫`;
const hm = (at: string) => new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
const people = (a: number, c: number) => [a > 0 && `${a} người lớn`, c > 0 && `${c} trẻ em`].filter(Boolean).join(', ') || '0 người';

/** Suất có sẵn còn lại (cùng cách tính với máy chủ: suất tính thêm tiền không trừ vào suất có sẵn) */
const leftOf = (r: Row) => {
  const used = r.checks.reduce((a, c) => ({ adults: a.adults + c.adults - c.extraAdults, children: a.children + c.children - c.extraChildren }), { adults: 0, children: 0 });
  const adults = Math.max(0, r.entitled.adults - used.adults);
  const children = Math.max(0, r.entitled.children - used.children);
  // trẻ em có thể đã dùng suất người lớn còn dư
  const total = Math.max(0, r.entitled.adults + r.entitled.children - used.adults - used.children);
  return total < adults + children ? { adults: Math.min(adults, total), children: Math.max(0, total - Math.min(adults, total)) } : { adults, children };
};
type Kind = 'todo' | 'room' | 'done';
const kindOf = (r: Row): Kind => {
  if (!r.included) return 'room';
  const l = leftOf(r);
  return l.adults + l.children > 0 ? 'todo' : 'done';
};
const ORDER: Record<Kind, number> = { todo: 0, room: 1, done: 2 };

export function BreakfastBoard({ list }: { list: BreakfastList }) {
  const [q, setQ] = useState('');
  const [view, setView] = useState<Kind | 'all'>('all');
  // giá suất nhà hàng vừa nhập: gợi ý lại cho phòng sau, đỡ gõ lại
  const [lastPrice, setLastPrice] = useState('');
  const all = useMemo(() => list.rows.map((r) => ({ r, kind: kindOf(r) })).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]), [list.rows]);
  const rows = useMemo(() => {
    const f = fold(q.trim());
    return all.filter(({ r, kind }) => (view === 'all' || kind === view) && (!f || r.rooms.some((n) => fold(n).includes(f)) || fold(r.guest).includes(f) || fold(r.code).includes(f)));
  }, [all, q, view]);
  const count = (k: Kind) => all.filter((x) => x.kind === k).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-2">
        <div className="relative lg:w-[22rem]">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input className={cn(ui.input, 'bg-card pl-10')} placeholder="Số phòng, tên khách" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm phòng" />
        </div>
        <div role="group" aria-label="Lọc phòng" className={ui.chipRow}>
          {([['todo', 'Chưa ăn', count('todo')], ['room', 'Chỉ phòng', count('room')], ['done', 'Đã ăn đủ', count('done')], ['all', 'Tất cả', all.length]] as const).map(([k, label, n]) => (
            <button key={k} type="button" className={ui.chip} aria-pressed={view === k} onClick={() => setView(k)}>{label} ({n})</button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
          {list.rows.length === 0 ? 'Sáng này không có khách lưu trú.' : view === 'todo' && !q ? 'Tất cả phòng có suất sẵn đã ăn đủ.' : 'Không có phòng khớp.'}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
          {rows.map(({ r, kind }) => <RoomCard key={`${r.reservationId}:${r.checks.length}`} r={r} kind={kind} propertyId={list.propertyId} date={list.date} lastPrice={lastPrice} onPrice={setLastPrice} />)}
        </ul>
      )}
    </div>
  );
}

function RoomCard({ r, kind, propertyId, date, lastPrice, onPrice }: { r: Row; kind: Kind; propertyId: string; date: string; lastPrice: string; onPrice: (v: string) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const left = leftOf(r);
  const [open, setOpen] = useState(false);
  const initial = kind === 'todo' ? left : kind === 'room' ? r.pax : { adults: 1, children: 0 };
  const [f, setF] = useState({ adults: String(initial.adults), children: String(initial.children), price: '' });
  const rooms = r.rooms.join(', ');
  const total = r.entitled.adults + r.entitled.children;
  const want = { adults: Number(f.adults || 0), children: Number(f.children || 0) };
  const count = want.adults + want.children;
  // Suất vượt tiêu chuẩn: trẻ em dùng suất người lớn còn dư trước khi tính thêm (khớp máy chủ)
  const free = Math.min(want.adults, left.adults);
  const extra = { adults: want.adults - free, children: Math.max(0, want.children - left.children - (left.adults - free)) };
  const over = extra.adults + extra.children > 0;
  const typed = f.price || (r.extraPrice ? '' : lastPrice);
  const unit = typed ? { adult: BigInt(typed), child: BigInt(typed) / 2n } : r.extraPrice ? { adult: BigInt(r.extraPrice.adult), child: BigInt(r.extraPrice.child) } : null;
  const amount = unit ? unit.adult * BigInt(extra.adults) + unit.child * BigInt(extra.children) : null;
  const act = (fn: () => Promise<{ error?: string }>) => start(async () => { setErr(''); const x = await fn(); if (x.error) return setErr(x.error); router.refresh(); });
  const serve = (n: { adults: number; children: number }, price?: string) => {
    if (price) onPrice(price);
    act(() => breakfastCheck(propertyId, { reservationId: r.reservationId, date, adults: n.adults, children: n.children, ...(price ? { extraPrice: price } : {}) }));
  };
  const cta = !over ? `Phục vụ ${count} suất` : amount !== null ? `Phục vụ, ghi ${vnd(amount.toString())} vào phòng` : 'Nhập giá một suất';

  return (
    <li className={cn('flex flex-col gap-3 rounded-xl border p-4', kind === 'done' ? 'bg-muted' : 'bg-card')} data-kind={kind}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className={cn('font-display text-2xl font-semibold tabular-nums', kind === 'done' && 'text-muted-foreground')}>{rooms}</div>
          <div className="text-sm text-muted-foreground">{r.guest}, {people(r.pax.adults, r.pax.children)}</div>
          {r.departing && <div className="text-xs text-muted-foreground">Trả phòng hôm nay</div>}
        </div>
        {kind === 'todo' ? <Badge className="bg-primary/10 font-semibold text-primary">Còn {left.adults + left.children} suất</Badge> : kind === 'room' ? <Badge variant="warning">Chỉ phòng</Badge> : <Badge variant="success">Đã ăn đủ {total}/{total}</Badge>}
      </div>

      <div className="mt-auto space-y-2">
        {r.checks.map((c) => (
          <div key={c.id} className="flex min-h-11 items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              Phục vụ lúc {hm(c.at)}{kind !== 'done' || r.checks.length > 1 || c.extraAdults + c.extraChildren > 0 ? `, ${people(c.adults, c.children)}` : ''}
              {c.extraAdults + c.extraChildren > 0 && `, ghi ${vnd(c.extraAmount)} vào phòng`}
            </span>
            {Number(c.extraAmount) === 0 && (
              <button
                type="button"
                className={cn(ui.link, 'shrink-0')}
                disabled={pending}
                aria-label={`Bỏ lượt ăn sáng ${hm(c.at)} của phòng ${rooms}`}
                onClick={async () => {
                  if (await ask({ action: 'fnb.breakfast_uncheck', subject: `Phòng ${rooms} · ${r.guest}`, details: [`${people(c.adults, c.children)} lúc ${hm(c.at)}`], confirmLabel: 'Bỏ lượt ăn' })) act(() => breakfastUncheck(c.id));
                }}
              >
                Bỏ lượt này
              </button>
            )}
          </div>
        ))}
        {open ? (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (count > 0 && !(over && amount === null)) serve(want, over ? typed || undefined : undefined); }}>
            <div className="flex items-end gap-2">
              <label className="w-24 text-xs text-muted-foreground">Người lớn<input inputMode="numeric" className={ui.input} value={f.adults} onChange={(e) => setF({ ...f, adults: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
              <label className="w-24 text-xs text-muted-foreground">Trẻ em<input inputMode="numeric" className={ui.input} value={f.children} onChange={(e) => setF({ ...f, children: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
              {over && (
                <label className="min-w-0 flex-1 text-xs text-muted-foreground">Giá một suất
                  <input inputMode="numeric" className={ui.input} placeholder={r.extraPrice ? groupDigits(r.extraPrice.adult) : 'VND'} value={groupDigits(typed)} onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 9); setF({ ...f, price: v }); if (!v) onPrice(''); }} autoFocus={kind !== 'todo' && !typed && !r.extraPrice} />
                </label>
              )}
              {!over && <GuardButton className={cn(ui.primary, 'min-w-0 flex-1')} disabled={pending} blocked={(count === 0 && 'Chưa chọn mục nào.')}>{cta}</GuardButton>}
            </div>
            {over && extra.children > 0 && typed && <p className="text-xs text-muted-foreground">Trẻ em tính nửa giá.</p>}
            {over && <GuardButton className={cn(ui.ghost, 'w-full')} disabled={pending || amount === null} blocked={(count === 0 && 'Chưa chọn mục nào.')}>{cta}</GuardButton>}
          </form>
        ) : kind === 'todo' ? (
          <div className="flex items-center gap-2">
            <button type="button" className={cn(ui.primary, 'flex-1')} disabled={pending} aria-label={`Phục vụ ${left.adults + left.children} suất phòng ${rooms}`} onClick={() => serve(left)}>Phục vụ {left.adults + left.children} suất</button>
            <button type="button" className={cn(ui.link, 'shrink-0')} onClick={() => setOpen(true)}>Đổi số người</button>
          </div>
        ) : (
          <button type="button" className={kind === 'done' ? ui.link : cn(ui.ghost, 'w-full')} onClick={() => setOpen(true)}>{kind === 'done' ? 'Khách ăn thêm, tính tiền' : r.checks.length ? 'Phục vụ thêm, tính thêm tiền' : 'Phục vụ, tính thêm tiền'}</button>
        )}
        {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      </div>
    </li>
  );
}
