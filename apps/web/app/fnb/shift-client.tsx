'use client';
import { fmtDate } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { CashierShift } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { closeShift, openShift } from './actions';

export const METHOD_VI: Record<string, string> = { CASH: 'Tiền mặt', CARD: 'Thẻ', BANK_TRANSFER: 'Chuyển khoản', EWALLET: 'Ví điện tử', VIETQR: 'VietQR', CITY_LEDGER: 'Công nợ', GIFT_VOUCHER: 'Phiếu quà tặng' };
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const digits = (v: string) => v.replace(/\D/g, '');

/** Báo cáo ca: tổng theo hình thức, tiền mặt phải có, chênh lệch */
export function ShiftReport({ s }: { s: CashierShift }) {
  const rows = Object.entries(s.totals.byMethod);
  return (
    <dl className="divide-y text-sm">
      <div className="flex justify-between py-1.5"><dt className="text-muted-foreground">Tiền đầu ca</dt><dd className="tabular-nums">{money(s.openingFloat)}</dd></div>
      {rows.length === 0 && <div className="py-1.5 text-muted-foreground">Chưa thu khoản nào.</div>}
      {rows.map(([m, v]) => (
        <div key={m} className="flex justify-between py-1.5"><dt>{METHOD_VI[m] ?? m} <span className="text-xs text-muted-foreground">({v.count})</span></dt><dd className="tabular-nums">{money(v.amount)}</dd></div>
      ))}
      <div className="flex justify-between py-1.5 font-medium"><dt>Tiền mặt phải có</dt><dd className="tabular-nums">{money(s.expectedCash)}</dd></div>
      {s.countedCash !== null && <div className="flex justify-between py-1.5"><dt>Tiền mặt đếm được</dt><dd className="tabular-nums">{money(s.countedCash)}</dd></div>}
      {s.variance !== null && <div className={cn('flex justify-between py-1.5 font-medium', s.variance === '0' ? 'text-success' : 'text-destructive')}><dt>Chênh lệch</dt><dd className="tabular-nums">{money(s.variance)}</dd></div>}
    </dl>
  );
}

/** Thanh ca thu ngân trên màn hình POS: mở ca với tiền đầu ca, xem số đã thu, đóng ca đếm tiền. */
export function ShiftBar({ propertyId, outletId, shift }: { propertyId: string; outletId?: string; shift: CashierShift | null }) {
  const router = useRouter();
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<'open' | 'close' | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [closed, setClosed] = useState<CashierShift | null>(null);
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, after?: (d: unknown) => void) =>
    start(async () => {
      setErr('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after?.(r.data);
      router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
      {shift ? (
        <>
          <span>Ca thu ngân mở lúc {hhmm(shift.openedAt)}</span>
          <span className="text-muted-foreground">đã thu {money(shift.totals.total)}, tiền mặt phải có {money(shift.expectedCash)}</span>
          <button className={cn(ui.small, 'ml-auto')} onClick={() => { setAmount(''); setNote(''); setOpen('close'); }}>Đóng ca</button>
        </>
      ) : (
        <>
          <span className="text-warning">Chưa mở ca thu ngân</span>
          <span className="text-muted-foreground">Mở ca để tiền thu được cộng vào báo cáo ca của bạn.</span>
          <button className={cn(ui.small, 'ml-auto')} onClick={() => { setAmount(''); setOpen('open'); }}>Mở ca</button>
        </>
      )}
      <Dialog open={open !== null || closed !== null} onOpenChange={(o) => { if (!o) { setOpen(null); setClosed(null); setErr(''); } }}>
        <DialogContent>
          {closed ? (
            <>
              <DialogHeader><DialogTitle>Đã đóng ca</DialogTitle><DialogDescription>Báo cáo ca từ {hhmm(closed.openedAt)} đến {hhmm(closed.closedAt!)}.</DialogDescription></DialogHeader>
              <div className="print-area space-y-2">
                <p className="hidden text-sm print:block">Biên bản bàn giao ca thu ngân: {closed.fullName ?? closed.username}, ngày kinh doanh {fmtDate(closed.businessDate)}, {hhmm(closed.openedAt)} đến {hhmm(closed.closedAt!)}</p>
                <ShiftReport s={closed} />
                {closed.note && <p className="text-sm">Ghi chú: {closed.note}</p>}
                <div className="hidden grid-cols-2 gap-8 pt-10 text-center text-sm print:grid"><span>Người giao ca</span><span>Người nhận ca / Kế toán</span></div>
              </div>
              <DialogFooter className="print:hidden"><button className={ui.ghost} onClick={() => window.print()}>In biên bản bàn giao</button></DialogFooter>
            </>
          ) : open === 'open' ? (
            <>
              <DialogHeader><DialogTitle>Mở ca thu ngân</DialogTitle><DialogDescription>Nhập tiền lẻ có trong két lúc nhận ca.</DialogDescription></DialogHeader>
              <label className="text-xs text-muted-foreground">Tiền đầu ca<input className={ui.input} inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} /></label>
              {err && <Alert variant="destructive">{err}</Alert>}
              <DialogFooter><button className={ui.primary} disabled={pending || amount === ''} onClick={() => go(() => openShift(propertyId, amount, outletId), () => setOpen(null))}>Mở ca</button></DialogFooter>
            </>
          ) : shift ? (
            <>
              <DialogHeader><DialogTitle>Đóng ca thu ngân</DialogTitle><DialogDescription>Đếm tiền mặt trong két rồi nhập số đếm được. Chênh lệch được lưu vào báo cáo ca.</DialogDescription></DialogHeader>
              <ShiftReport s={shift} />
              <label className="text-xs text-muted-foreground">Tiền mặt đếm được<input className={ui.input} inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} /></label>
              {amount !== '' && <p className={cn('text-sm', BigInt(amount) === BigInt(shift.expectedCash) ? 'text-success' : 'text-destructive')}>Chênh lệch {money((BigInt(amount) - BigInt(shift.expectedCash)).toString())}</p>}
              <label className="text-xs text-muted-foreground">Ghi chú{amount !== '' && BigInt(amount) !== BigInt(shift.expectedCash) && ' (bắt buộc khi có chênh lệch)'}<input className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} /></label>
              {err && <Alert variant="destructive">{err}</Alert>}
              <DialogFooter><button className={ui.primary} disabled={pending || amount === '' || (BigInt(amount) !== BigInt(shift.expectedCash) && note.trim().length < 10)} onClick={async () => { if (!(await ask({ action: 'pos.shift_close', subject: `Ca thu ngân, tiền mặt đếm được ${money(amount)}`, details: ['Sau khi đóng ca không ghi thêm thanh toán vào ca này được.'] }))) return; go(() => closeShift(shift.id, amount, note.trim() || undefined), (d) => { setOpen(null); setClosed(d as CashierShift); }); }}>Đóng ca</button></DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
