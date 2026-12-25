'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { newId } from '@/lib/uuid';
import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { Minus, Plus, Search, X } from 'lucide-react';
import type { MinibarRoom } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { postMinibar } from '../actions';

type Line = { description: string; unitPrice: string; quantity: number };
const vnd = (v: string | number | bigint) => `${Number(v).toLocaleString('vi-VN')} đ`;
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Chọn phòng đang có khách, bấm món hay dùng (giá lần ghi gần nhất) hoặc nhập món mới, rồi ghi một lần vào folio */
export function MinibarDesk({ rooms, recent, initialRoomId, canPost, canOpenFolio }: { rooms: MinibarRoom[]; recent: { description: string; unitPrice: string }[]; initialRoomId: string | null; canPost: boolean; canOpenFolio: boolean }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<MinibarRoom | null>(() => rooms.find((r) => r.roomId === initialRoomId) ?? null);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState({ description: '', unitPrice: '' });
  const [requestId, setRequestId] = useState(() => newId());
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ text: string; reservationId: string } | null>(null);

  const shown = useMemo(() => {
    const k = fold(q.trim());
    return k ? rooms.filter((r) => fold(r.number).includes(k) || fold(r.guest).includes(k)) : rooms;
  }, [rooms, q]);
  const total = lines.reduce((s, l) => s + Number(l.unitPrice) * l.quantity, 0);

  const add = (description: string, unitPrice: string) => {
    setDone(null);
    setLines((xs) => {
      const i = xs.findIndex((x) => fold(x.description) === fold(description) && x.unitPrice === unitPrice);
      if (i >= 0) return xs.map((x, j) => (j === i ? { ...x, quantity: Math.min(99, x.quantity + 1) } : x));
      return [...xs, { description, unitPrice, quantity: 1 }];
    });
  };
  const bump = (i: number, d: number) => setLines((xs) => xs.flatMap((x, j) => (j !== i ? [x] : x.quantity + d <= 0 ? [] : [{ ...x, quantity: Math.min(99, x.quantity + d) }])));
  const pick = (r: MinibarRoom) => {
    if (sel?.roomId !== r.roomId) {
      setLines([]);
      setRequestId(newId());
    }
    setSel(r);
    setErr('');
    setDone(null);
  };
  const draftOk = draft.description.trim().length >= 2 && /^\d+$/.test(draft.unitPrice) && Number(draft.unitPrice) > 0;

  const submit = () => {
    if (!sel || !lines.length) return;
    start(async () => {
      setErr('');
      const r = await postMinibar(sel.reservationId, { roomId: sel.roomId, requestId, items: lines });
      if (r.error || !r.result) return setErr(r.error ?? 'Không ghi được minibar');
      const x = r.result;
      setDone({ text: x.duplicate ? `Phòng ${x.room}: lần ghi này đã có trên folio, không ghi thêm` : `Đã ghi ${x.items} món, ${vnd(x.total)} vào folio phòng ${x.room}${x.routed ? ' (theo định tuyến folio của đặt phòng)' : ''}`, reservationId: sel.reservationId });
      setLines([]);
      setRequestId(newId());
    });
  };

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <section className="min-w-0 space-y-2" aria-label="Phòng đang có khách">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input className={cn(ui.input, 'pl-9')} placeholder="Số phòng hoặc tên khách" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm phòng" />
        </label>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-3">
          {shown.map((r) => (
            <li key={`${r.reservationId}|${r.roomId}`}>
              <button type="button" onClick={() => pick(r)} aria-pressed={sel?.roomId === r.roomId} className={cn('flex min-h-14 w-full flex-col items-start rounded-xl border bg-card px-3 py-2 text-left', sel?.roomId === r.roomId && 'border-primary ring-1 ring-primary')}>
                <span className="text-base font-semibold tabular-nums">{r.number}</span>
                <span className="w-full truncate text-xs text-muted-foreground">{r.guest}</span>
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="col-span-full text-sm text-muted-foreground">Không thấy phòng nào khớp.</li>}
        </ul>
      </section>

      <section className="min-w-0 space-y-3 rounded-2xl border bg-card p-4" aria-label="Món minibar">
        {!sel ? (
          <p className="text-sm text-muted-foreground">Chọn một phòng đang có khách để ghi minibar.</p>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">Phòng <span className="tabular-nums">{sel.number}</span></h2>
              <span className="truncate text-sm text-muted-foreground">{sel.guest} · trả {sel.checkOut.split('-').reverse().join('/')}</span>
            </div>
            {!sel.hasOpenFolio && <p role="alert" className="text-sm text-destructive">Đặt phòng không còn folio mở. Báo lễ tân mở folio trước khi ghi minibar.</p>}
            {recent.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Món hay ghi (bấm để thêm)</p>
                <div className="flex flex-wrap gap-2">
                  {recent.map((it) => (
                    <button key={`${it.description}|${it.unitPrice}`} type="button" className={ui.small} disabled={!canPost || !sel.hasOpenFolio} onClick={() => add(it.description, it.unitPrice)}>
                      {it.description} · <span className="tabular-nums">{vnd(it.unitPrice)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <form className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] gap-2" onSubmit={(e) => { e.preventDefault(); if (draftOk) { add(draft.description.trim(), String(Number(draft.unitPrice))); setDraft({ description: '', unitPrice: '' }); } }}>
              <input className={cn(ui.input, 'min-w-0')} placeholder="Món khác: bia, nước suối…" value={draft.description} maxLength={120} onChange={(e) => setDraft({ ...draft, description: e.target.value })} aria-label="Tên món" disabled={!canPost || !sel.hasOpenFolio} />
              <input className={cn(ui.input, 'min-w-0 tabular-nums')} inputMode="numeric" placeholder="Đơn giá" value={groupDigits(draft.unitPrice)} onChange={(e) => setDraft({ ...draft, unitPrice: e.target.value.replace(/\D/g, '').slice(0, 10) })} aria-label="Đơn giá" disabled={!canPost || !sel.hasOpenFolio} />
              <button type="submit" className={ui.ghost} disabled={!draftOk || !canPost || !sel.hasOpenFolio}>Thêm</button>
            </form>
            {lines.length > 0 && (
              <ul className="divide-y rounded-xl border">
                {lines.map((l, i) => (
                  <li key={`${l.description}|${l.unitPrice}`} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{l.description}<span className="block text-xs text-muted-foreground tabular-nums">{vnd(l.unitPrice)} / món</span></span>
                    <button type="button" className={cn(ui.small, 'w-11 px-0')} onClick={() => bump(i, -1)} aria-label={`Bớt ${l.description}`}>{l.quantity === 1 ? <X className="size-4" /> : <Minus className="size-4" />}</button>
                    <span className="w-6 text-center font-medium tabular-nums" aria-label="Số lượng">{l.quantity}</span>
                    <button type="button" className={cn(ui.small, 'w-11 px-0')} onClick={() => bump(i, 1)} aria-label={`Thêm ${l.description}`}><Plus className="size-4" /></button>
                    <span className="w-20 shrink-0 text-right tabular-nums sm:w-24">{vnd(Number(l.unitPrice) * l.quantity)}</span>
                  </li>
                ))}
              </ul>
            )}
            {canPost ? (
              <GuardButton type="button" className={cn(ui.primary, 'h-12 w-full')} disabled={busy || !sel.hasOpenFolio} blocked={(!lines.length && 'Chưa có dòng nào để gửi.')} onClick={submit}>
                {busy ? 'Đang ghi…' : lines.length ? `Ghi ${vnd(total)} vào folio phòng ${sel.number}` : 'Chọn món để ghi'}
              </GuardButton>
            ) : (
              <p className="text-sm text-muted-foreground">Tài khoản chưa có quyền ghi minibar. Nhờ quản lý cấp quyền "Ghi minibar khi khách đang ở".</p>
            )}
          </>
        )}
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        {done && (
          <p role="status" className="rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
            {done.text}
            {canOpenFolio && <> · <Link className="underline underline-offset-4" href={`/reservations/${done.reservationId}`}>Xem folio</Link></>}
          </p>
        )}
      </section>
    </div>
  );
}
