'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { FnbCheck, FnbOpenCheck, FnbTable } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { arAgents, mergeCheck, moveTable, payCheck, splitCheck } from './actions';
import { METHOD_VI } from './shift-client';

const METHODS = ['CASH', 'CARD', 'BANK_TRANSFER', 'EWALLET', 'CITY_LEDGER', 'GIFT_VOUCHER', 'LOYALTY'] as const;
const digits = (v: string) => v.replace(/\D/g, '');

/** Tách bill, gộp bill, thanh toán nhiều hình thức cho một order đang mở */
export function BillActions({ check, others, backHref, primary, onRoom, roomOpen, onVietQr, tables, extra, children }: { check: FnbCheck; others: (FnbOpenCheck & { label?: string })[]; backHref: string; primary: boolean; onRoom: () => void; roomOpen: boolean; onVietQr: () => void; tables: FnbTable[]; extra?: React.ReactNode; children?: React.ReactNode }) {
  const router = useRouter();
  const [mode, setMode] = useState<'split' | 'move' | 'pay' | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const live = check.items.filter((i) => !i.voidedAt);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const total = BigInt(check.totals.total);
  const [rows, setRows] = useState<{ method: string; amount: string; reference: string; agentId?: string }[]>([]);
  const [agents, setAgents] = useState<{ id: string; code: string; name: string }[] | null>(null);
  const needAgents = rows.some((r) => r.method === 'CITY_LEDGER');
  useEffect(() => {
    if (needAgents && agents === null) arAgents().then((r) => setAgents(r.data ?? []));
  }, [needAgents, agents]);
  const [done, setDone] = useState<{ change: string } | null>(null);
  // Phase 131: số điện thoại khách thành viên (bill không gắn phòng): tích điểm khi đóng bill, bắt buộc khi trả bằng điểm
  const [memberPhone, setMemberPhone] = useState('');
  const usesPoints = rows.some((r) => r.method === 'LOYALTY');
  const tendered = rows.reduce((a, r) => a + BigInt(r.amount || '0'), 0n);
  const cash = rows.filter((r) => r.method === 'CASH').reduce((a, r) => a + BigInt(r.amount || '0'), 0n);
  const change = tendered - total;
  const payOk = rows.length > 0 && tendered >= total && change <= cash && rows.every((r) => r.amount !== '' && BigInt(r.amount) > 0n && (r.method !== 'CITY_LEDGER' || !!r.agentId) && (r.method !== 'GIFT_VOUCHER' || r.reference.trim().length >= 4)) && (!usesPoints || memberPhone.replace(/\D/g, '').length >= 9);
  const picked = Object.entries(qty).filter(([, q]) => q > 0);
  const close = () => { setMode(null); setErr(''); };
  const go = <T,>(fn: () => Promise<{ error?: string; data?: T }>, after: (d: T | undefined) => void) =>
    start(async () => {
      setErr('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after(r.data);
    });

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <GuardButton className={ui.ghost} blocked={(live.length === 0 && 'Chưa có dòng nào để gửi.')} aria-expanded={roomOpen} onClick={onRoom}>Ghi vào phòng</GuardButton>
        <GuardButton className={primary ? ui.primary : ui.ghost} blocked={(live.length === 0 && 'Chưa có dòng nào để gửi.')} onClick={() => { setRows([{ method: 'CASH', amount: check.totals.total, reference: '' }]); setDone(null); setMode('pay'); }}>Thu tiền</GuardButton>
      </div>
      {children}
      <div className="flex flex-wrap items-center justify-between">
        <GuardButton type="button" className={ui.link} blocked={(live.length === 0 && 'Chưa có dòng nào để gửi.')} onClick={() => { setQty({}); setMode('split'); }}>Tách bill</GuardButton>
        <button type="button" className={ui.link} disabled={others.length === 0 && tables.length === 0} onClick={() => { setFrom(others[0]?.id ?? ''); setTo(tables[0]?.id ?? ''); setMode('move'); }}>Chuyển, gộp bàn</button>
        {extra}
      </div>
      <Dialog open={mode !== null} onOpenChange={(o) => { if (!o) { if (done) router.push(backHref); close(); } }}>
        <DialogContent>
          {mode === 'split' && (
            <>
              <DialogHeader><DialogTitle>Tách bill</DialogTitle><DialogDescription>Chọn món và số lượng chuyển sang bill mới. Bill hiện tại phải còn ít nhất một món.</DialogDescription></DialogHeader>
              <ul className="divide-y text-sm">
                {live.map((i) => (
                  <li key={i.id} className="flex items-center gap-2 py-2">
                    <span className="flex-1">{i.name} <span className="text-xs text-muted-foreground">({i.quantity})</span></span>
                    <button className={ui.small} aria-label={`Bớt ${i.name}`} onClick={() => setQty({ ...qty, [i.id]: Math.max(0, (qty[i.id] ?? 0) - 1) })}>−</button>
                    <span className="w-6 text-center tabular-nums">{qty[i.id] ?? 0}</span>
                    <button className={ui.small} aria-label={`Thêm ${i.name}`} onClick={() => setQty({ ...qty, [i.id]: Math.min(i.quantity, (qty[i.id] ?? 0) + 1) })}>+</button>
                  </li>
                ))}
              </ul>
              {err && <Alert variant="destructive">{err}</Alert>}
              <DialogFooter><button className={ui.primary} disabled={pending || picked.length === 0} onClick={() => go(() => splitCheck(check.id, picked.map(([itemId, quantity]) => ({ itemId, quantity }))), (d) => { close(); router.push(`${backHref}&check=${(d as { id: string }).id}`); })}>Tách {picked.reduce((a, [, q]) => a + q, 0)} món sang bill mới</button></DialogFooter>
            </>
          )}
          {mode === 'move' && (
            <>
              <DialogHeader><DialogTitle>Chuyển, gộp bàn</DialogTitle><DialogDescription>Chuyển bill này sang bàn trống, hoặc gộp bill của bàn khác vào bill này.</DialogDescription></DialogHeader>
              {err && <Alert variant="destructive">{err}</Alert>}
              {tables.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-xs text-muted-foreground">Chuyển sang bàn trống
                    <select className={ui.input} value={to} onChange={(e) => setTo(e.target.value)}>{tables.map((t) => <option key={t.id} value={t.id}>{t.name}, {t.seats} chỗ</option>)}</select>
                  </label>
                  <button className={cn(ui.primary, 'w-full')} disabled={pending || !to} onClick={() => go(() => moveTable(check.id, to), () => { close(); router.refresh(); })}>Chuyển sang {tables.find((t) => t.id === to)?.name}</button>
                </div>
              )}
              {others.length > 0 && (
                <div className={cn('space-y-2', tables.length > 0 && 'border-t pt-4')}>
                  <label className="block text-xs text-muted-foreground">Gộp bill khác vào bill này (giảm giá tính theo bill này)
                    <select className={ui.input} value={from} onChange={(e) => setFrom(e.target.value)}>{others.map((o) => <option key={o.id} value={o.id}>{o.label ?? o.guestName ?? 'Không bàn'}, {o.number}, {money(o.total)}</option>)}</select>
                  </label>
                  <button className={cn(ui.ghost, 'w-full')} disabled={pending || !from} onClick={() => go(() => mergeCheck(check.id, from), () => { close(); router.refresh(); })}>Gộp vào bill này</button>
                </div>
              )}
            </>
          )}
          {mode === 'pay' && (
            <>
              <DialogHeader><DialogTitle>{done ? 'Đã thanh toán' : `Thanh toán ${money(check.totals.total)}`}</DialogTitle><DialogDescription>{done ? 'Bill đã đóng.' : 'Có thể chia nhiều hình thức. Chỉ tiền mặt được đưa dư, hệ thống tính tiền thối.'}</DialogDescription></DialogHeader>
              {done ? (
                <p className="text-center text-2xl font-semibold tabular-nums">Tiền thối {money(done.change)}</p>
              ) : (
                <div className="space-y-2">
                  {rows.map((r, i) => (
                    <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                      <select aria-label="Hình thức" className={ui.input} value={r.method} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, method: e.target.value } : x)))}>{METHODS.map((m) => <option key={m} value={m}>{METHOD_VI[m]}</option>)}</select>
                      <input aria-label="Số tiền" className={ui.input} inputMode="numeric" value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: digits(e.target.value) } : x)))} />
                      <button className={ui.small} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Bỏ</button>
                      {r.method === 'CITY_LEDGER' && (
                        <select aria-label="Đối tác công nợ" className={cn(ui.input, 'col-span-3')} value={r.agentId ?? ''} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, agentId: e.target.value || undefined } : x)))}>
                          <option value="">{agents === null ? 'Đang tải đối tác…' : agents.length ? 'Chọn đối tác nhận công nợ' : 'Chưa có đối tác công nợ'}</option>
                          {agents?.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                        </select>
                      )}
                      {r.method !== 'CASH' && r.method !== 'CITY_LEDGER' && r.method !== 'LOYALTY' && <input aria-label={r.method === 'GIFT_VOUCHER' ? 'Mã phiếu quà tặng' : 'Mã giao dịch'} placeholder={r.method === 'GIFT_VOUCHER' ? 'Mã phiếu quà tặng (GV-…)' : 'Mã giao dịch (tuỳ chọn)'} className={cn(ui.input, 'col-span-3')} value={r.reference} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, reference: e.target.value } : x)))} />}
                    </div>
                  ))}
                  {!check.reservationId && (
                    <label className="block text-sm">Số điện thoại khách thành viên {usesPoints ? '(bắt buộc khi trả bằng điểm)' : '(để tích điểm, không bắt buộc)'}
                      <input aria-label="Số điện thoại khách thành viên" inputMode="tel" className={cn(ui.input, 'mt-1')} value={memberPhone} onChange={(e) => setMemberPhone(e.target.value.replace(/[^\d+ ]/g, ''))} maxLength={20} />
                    </label>
                  )}
                  <button className={ui.small} disabled={rows.length >= 6} onClick={() => setRows([...rows, { method: 'CARD', amount: total > tendered ? String(total - tendered) : '', reference: '' }])}>Thêm hình thức</button>
                  <p className={cn('text-sm tabular-nums', tendered < total || change > cash ? 'text-destructive' : 'text-success')}>
                    {tendered < total ? `Còn thiếu ${money(String(total - tendered))}` : change > cash ? 'Chỉ tiền mặt được đưa dư' : change > 0n ? `Tiền thối ${money(String(change))}` : 'Đủ tiền'}
                  </p>
                </div>
              )}
              {err && <Alert variant="destructive">{err}</Alert>}
              <DialogFooter>
                {!done && <button className={ui.ghost} disabled={pending} title="Đóng bill rồi hiện mã VietQR cho khách quét" onClick={() => { close(); onVietQr(); }}>Thu bằng VietQR</button>}
                {done ? <button className={ui.primary} onClick={() => router.push(backHref)}>Về sơ đồ bàn</button> : (
                  <button className={ui.primary} disabled={pending || !payOk} onClick={() => go(() => payCheck(check.id, rows.map(({ reference, agentId, ...x }) => (x.method === 'GIFT_VOUCHER' ? { ...x, voucherCode: reference.trim() } : { ...x, ...(x.method === 'CITY_LEDGER' && agentId ? { agentId } : {}), ...(reference.trim() && x.method !== 'LOYALTY' ? { reference: reference.trim() } : {}) })), memberPhone.trim() || undefined), (d) => setDone({ change: (d as { change: string }).change }))}>Thu tiền và đóng bill</button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
