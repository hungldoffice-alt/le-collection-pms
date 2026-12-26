'use client';
import { GuardButton } from '@/components/pms/guard-button';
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

export const METHOD_VI: Record<string, string> = { CASH: 'Tiền mặt', CARD: 'Thẻ', BANK_TRANSFER: 'Chuyển khoản', EWALLET: 'Ví điện tử', VIETQR: 'VietQR', CITY_LEDGER: 'Công nợ', GIFT_VOUCHER: 'Phiếu quà tặng', LOYALTY: 'Điểm thưởng' };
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
export type HandoverItem = { id: string; priority: string; priorityLabel: string; categoryLabel: string; title: string; body: string | null; roomNumber: string | null; createdBy: string; createdAt: string };
export function ShiftBar({ propertyId, outletId, shift, handover = [] }: { propertyId: string; outletId?: string; shift: CashierShift | null; handover?: HandoverItem[] }) {
  const router = useRouter();
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<'open' | 'close' | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [closed, setClosed] = useState<CashierShift | null>(null);
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const allAcked = handover.every((h) => acked.has(h.id));
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, after?: (d: unknown) => void) =>
    start(async () => {
      setErr('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after?.(r.data);
      router.refresh();
    });
  return (
    <div className={cn('flex items-center gap-2 rounded-lg border px-3 text-sm', shift ? 'flex-wrap bg-card py-2' : 'border-warning/40 bg-warning/5 py-1.5')}>
      {shift ? (
        <>
          <span>Ca thu ngân mở lúc {hhmm(shift.openedAt)}</span>
          <span className="text-muted-foreground">đã thu {money(shift.totals.total)}, tiền mặt phải có {money(shift.expectedCash)}</span>
          <button className={cn(ui.small, 'ml-auto')} onClick={() => { setAmount(''); setNote(''); setOpen('close'); }}>Đóng ca</button>
        </>
      ) : (
        <>
          <span className="font-semibold text-warning">Chưa mở ca thu ngân</span>
          <span className="hidden text-muted-foreground sm:inline">Mở ca để tiền thu được cộng vào báo cáo ca của bạn.</span>
          <button className={cn(ui.small, 'ml-auto shrink-0')} onClick={() => { setAmount(''); setOpen('open'); }}>Mở ca</button>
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
              {handover.length > 0 && (
                <fieldset className="space-y-2 rounded-lg border border-warning/50 p-3 text-sm">
                  <legend className="px-1 font-medium">Việc bàn giao cần xác nhận đã đọc ({handover.length})</legend>
                  {handover.map((h) => (
                    <label key={h.id} className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1" checked={acked.has(h.id)} onChange={(e) => setAcked((x) => { const n = new Set(x); if (e.target.checked) n.add(h.id); else n.delete(h.id); return n; })} />
                      <span><span className={cn('text-xs font-medium', h.priority === 'URGENT' ? 'text-destructive' : 'text-warning')}>{h.priorityLabel}</span> · <span className="text-xs text-muted-foreground">{h.categoryLabel}{h.roomNumber ? ` · phòng ${h.roomNumber}` : ''} · {h.createdBy}</span><span className="block">{h.title}</span>{h.body && <span className="block text-xs text-muted-foreground">{h.body}</span>}</span>
                    </label>
                  ))}
                  <a className={`${ui.link} -ml-2`} href="/shift-log">Mở sổ giao ca</a>
                </fieldset>
              )}
              <label className="text-xs text-muted-foreground">Tiền đầu ca<input className={ui.input} inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} /></label>
              {err && <Alert variant="destructive">{err}</Alert>}
              <DialogFooter><GuardButton className={ui.primary} disabled={pending || !allAcked} missing={[amount === '' && 'số tiền']} onClick={() => go(() => openShift(propertyId, amount, outletId, handover.length ? [...acked] : undefined), () => setOpen(null))}>{allAcked ? 'Mở ca' : 'Xác nhận đủ việc bàn giao để mở ca'}</GuardButton></DialogFooter>
            </>
          ) : shift ? (
            <>
              <DialogHeader><DialogTitle>Đóng ca thu ngân</DialogTitle><DialogDescription>Đếm tiền mặt trong két rồi nhập số đếm được. Chênh lệch được lưu vào báo cáo ca.</DialogDescription></DialogHeader>
              <ShiftReport s={shift} />
              <label className="text-xs text-muted-foreground">Tiền mặt đếm được<input className={ui.input} inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} /></label>
              {/* Rà giao diện 13/12: chênh lệch hiện thành khung cảnh báo nổi bật, kèm hướng xử lý */}
              {amount !== '' && (BigInt(amount) === BigInt(shift.expectedCash) ? (
                <Alert variant="success" title="Khớp tiền mặt">Số đếm được bằng số máy tính ({money(shift.expectedCash)}).</Alert>
              ) : (
                <Alert variant="destructive" title={`${BigInt(amount) > BigInt(shift.expectedCash) ? 'Thừa' : 'Thiếu'} ${money((BigInt(amount) > BigInt(shift.expectedCash) ? BigInt(amount) - BigInt(shift.expectedCash) : BigInt(shift.expectedCash) - BigInt(amount)).toString())} so với sổ`}>
                  Máy tính {money(shift.expectedCash)}, đếm được {money(amount)}. Đếm lại két trước khi đóng ca. Vẫn lệch thì ghi rõ lý do (ít nhất 10 ký tự); báo cáo ca gửi kế toán đối chiếu.
                </Alert>
              ))}
              <label className="text-xs text-muted-foreground">Ghi chú{amount !== '' && BigInt(amount) !== BigInt(shift.expectedCash) && ' (bắt buộc khi có chênh lệch)'}<input className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} /></label>
              {err && <Alert variant="destructive">{err}</Alert>}
              <DialogFooter><GuardButton className={ui.primary} disabled={pending || (BigInt(amount) !== BigInt(shift.expectedCash) && note.trim().length < 10)} missing={[amount === '' && 'số tiền']} onClick={async () => { if (!(await ask({ action: 'pos.shift_close', subject: `Ca thu ngân, tiền mặt đếm được ${money(amount)}`, details: ['Sau khi đóng ca không ghi thêm thanh toán vào ca này được.'] }))) return; go(() => closeShift(shift.id, amount, note.trim() || undefined), (d) => { setOpen(null); setClosed(d as CashierShift); }); }}>Đóng ca</GuardButton></DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
