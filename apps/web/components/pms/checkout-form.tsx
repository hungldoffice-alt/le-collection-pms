'use client';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import type { ReservationOverview } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GuardButton } from '@/components/pms/guard-button';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { chargeRoomNights, checkOut, checkoutContext } from '@/app/reservations/actions';
import { CashShiftHint } from './cash-shift-hint';

/**
 * Hộp "Thu tiền và trả phòng" dùng chung cho mọi lối vào (trang đặt phòng, Quầy lễ tân, ô tìm kiếm).
 * Trước 26/12/2026 chỉ trang đặt phòng có hộp này; hai lối kia gọi thẳng lệnh trả phòng không kèm khoản thu,
 * nên khách còn nợ thì xác nhận xong mới báo lỗi và lễ tân phải mở trang khác để thu.
 * Máy chủ vẫn là nơi chặn khi còn nợ; hộp này chỉ đổi cách hỏi.
 */
const METHODS = [['CASH', 'Tiền mặt'], ['BANK_TRANSFER', 'Chuyển khoản'], ['CARD', 'Thẻ'], ['VIETQR', 'VietQR'], ['EWALLET', 'Ví điện tử'], ['CITY_LEDGER', 'Công nợ đối tác']] as const;
const vnd = (v: string | number) => Number(v).toLocaleString('vi-VN') + ' ₫';

type NightMode = 'FULL' | 'PARTIAL' | 'WAIVE';
const NIGHT_MODES: [NightMode, string, string][] = [
  ['FULL', 'Thu đủ', 'Khách đã ngủ lại, hoặc phải trả trọn đêm.'],
  ['PARTIAL', 'Thu một phần', 'Khách chỉ dùng phòng trong ngày.'],
  ['WAIVE', 'Miễn', 'Khách đi sớm, không ngủ đêm này.'],
];
/**
 * Tiền phòng chỉ vào folio khi chạy kiểm toán đêm. Khách đi trước lúc đó thì bắt chọn cách thu, nếu không khoản này mất.
 * Thu đủ / một phần: ghi vào folio trước, rồi khung bên dưới hiện số phải thu mới. Miễn: gửi lý do cùng lúc trả phòng.
 */
function PendingNights({ nights, pending, mode, setMode, reason, setReason, onCharge }: { nights: { date: string; amount: string }[]; pending: boolean; mode: NightMode | null; setMode: (m: NightMode) => void; reason: string; setReason: (v: string) => void; onCharge: (b: { mode: 'FULL' | 'PARTIAL'; amount?: string; reason?: string }) => void }) {
  const [amount, setAmount] = useState('');
  const total = nights.reduce((s, n) => s + BigInt(n.amount), 0n);
  const reasonOk = reason.trim().length >= 10;
  const amountOk = /^\d+$/.test(amount) && BigInt(amount) > 0n && BigInt(amount) < total;
  return (
    <fieldset className="space-y-3 rounded-md border border-warning/50 bg-warning/10 p-3">
      <legend className="sr-only">Tiền phòng chưa ghi</legend>
      <div className="space-y-1" role="status">
        <p className="font-medium">Tiền phòng đêm {nights.map((n) => `${n.date.slice(8, 10)}/${n.date.slice(5, 7)}`).join(', ')} chưa vào folio: <span className="tabular-nums">{vnd(total.toString())}</span></p>
        <p className="text-xs text-muted-foreground">Kiểm toán đêm chưa chạy cho đêm này. Chọn cách thu trước khi trả phòng.</p>
      </div>
      <div className="grid gap-1">
        {NIGHT_MODES.map(([v, label, hint]) => (
          <label key={v} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border bg-card px-3 py-2 has-[:checked]:border-primary">
            <input type="radio" name="night-mode" className="size-4 shrink-0" checked={mode === v} onChange={() => setMode(v)} />
            <span><span className="block font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
          </label>
        ))}
      </div>
      {mode === 'PARTIAL' && (
        <label className="block text-xs text-muted-foreground">Số tiền thu (nhỏ hơn {vnd(total.toString())})
          <input className={ui.input} inputMode="numeric" value={groupDigits(amount)} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
        </label>
      )}
      {(mode === 'PARTIAL' || mode === 'WAIVE') && (
        <label className="block text-xs text-muted-foreground">Lý do (tối thiểu 10 ký tự, ghi vào nhật ký kiểm soát)
          <input className={ui.input} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {(mode === 'FULL' || mode === 'PARTIAL') && (
        <button type="button" className={ui.primary} disabled={pending || (mode === 'PARTIAL' && !(amountOk && reasonOk))} onClick={() => onCharge(mode === 'FULL' ? { mode } : { mode, amount, reason: reason.trim() })}>Ghi tiền phòng vào folio</button>
      )}
    </fieldset>
  );
}

type Pay = { folioId: string; method: string; amount: string; reference: string };
/** Trả phòng một bước: thu tiền còn nợ trên từng folio rồi đóng folio và nhả phòng trong cùng một giao dịch. */
export function CheckOutForm({ r, pending, onSave, onCharge, onOpenFolio, openIncidents = 0 }: { onOpenFolio: (folioId: string) => void; r: ReservationOverview; pending: boolean; openIncidents?: number; onCharge: (b: { mode: 'FULL' | 'PARTIAL'; amount?: string; reason?: string }) => void; onSave: (p: { folioId: string; method: string; amount: string; reference?: string }[], ackOpenIncidents: boolean, waiveReason?: string) => void }) {
  const [ack, setAck] = useState(false);
  const nights = r.pendingNights ?? [];
  const [mode, setMode] = useState<NightMode | null>(null);
  const [reason, setReason] = useState('');
  const nightsOk = nights.length === 0 || (mode === 'WAIVE' && reason.trim().length >= 10);
  const settled = nights.length === 0 || mode === 'WAIVE';
  const open = r.folios.filter((f) => f.status === 'OPEN');
  const owed = (): Pay[] => open.filter((f) => BigInt(f.balance) > 0n).map((f) => ({ folioId: f.id, method: 'CASH', amount: f.balance, reference: '' }));
  const [rows, setRows] = useState<Pay[]>(owed);
  // Vừa ghi tiền phòng vào folio: số dư đổi trong lúc hộp đang mở, tính lại các dòng phải thu
  const balances = open.map((f) => `${f.id}:${f.balance}`).join('|');
  const [seen, setSeen] = useState(balances);
  if (seen !== balances) {
    setSeen(balances);
    setRows(owed());
  }
  const paidFor = (id: string) => rows.filter((x) => x.folioId === id).reduce((s, x) => s + (BigInt(x.amount || '0') || 0n), 0n);
  const remaining = open.map((f) => ({ f, left: BigInt(f.balance) - paidFor(f.id) }));
  const ok = remaining.every((x) => x.left === 0n) && rows.every((x) => /^\d+$/.test(x.amount) && BigInt(x.amount) > 0n);
  const set = (i: number, k: keyof Pay, v: string) => setRows(rows.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <>
      <DialogHeader><DialogTitle>Trả phòng</DialogTitle><DialogDescription>Thu đủ số còn nợ trên từng folio. Có thể chia nhiều hình thức thanh toán.</DialogDescription></DialogHeader>
      <div className="space-y-4 text-sm">
        {openIncidents > 0 && (
          <div role="alert" className="space-y-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-destructive">
            <p className="font-medium">Khách còn {openIncidents} sự cố chưa xử lý.</p>
            <p>Gặp khách để xin lỗi và bù đắp trước khi khách đi; ghi cách xử lý ở mục Sự cố trong kỳ ở.</p>
            <label className="flex items-center gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />Đã trao đổi với khách, vẫn cho trả phòng</label>
          </div>
        )}
        {nights.length > 0 && <PendingNights nights={nights} pending={pending} mode={mode} setMode={setMode} reason={reason} setReason={setReason} onCharge={onCharge} />}
        {open.length === 0 && <p className="text-muted-foreground">Không còn folio mở.</p>}
        {remaining.map(({ f, left }) => (
          <div key={f.id} className="space-y-2 rounded-md border p-3">
            <div className="flex justify-between gap-2"><span className="font-medium">{f.label}</span><span className="tabular-nums">{BigInt(f.balance) < 0n ? `${!settled ? 'Đã trả trước' : 'Khách trả dư'} ${vnd((-BigInt(f.balance)).toString())}` : BigInt(f.balance) === 0n ? 'Đã thu đủ' : `Còn nợ ${vnd(f.balance)}`}</span></div>
            {/* Còn đêm chưa ghi tiền (và không miễn) thì số âm thường là tiền cọc, chưa phải tiền dư */}
            {BigInt(f.balance) < 0n && settled && (
              <div role="alert" className="space-y-2 rounded-md border border-warning/40 bg-warning/5 p-3">
                <p>Hoàn cho khách {vnd((-BigInt(f.balance)).toString())} trước khi trả phòng: mở folio, bấm Hoàn tiền dư, rồi quay lại đây.</p>
                <button type="button" className={ui.ghost} onClick={() => onOpenFolio(f.id)}>Mở folio để hoàn tiền</button>
              </div>
            )}
            {rows.map((x, i) => x.folioId === f.id && (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <select aria-label="Hình thức" className={ui.input} value={x.method} onChange={(e) => set(i, 'method', e.target.value)}>{METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <input aria-label="Số tiền" className={ui.input} inputMode="numeric" value={groupDigits(x.amount)} onChange={(e) => set(i, 'amount', e.target.value.replace(/\D/g, ''))} />
                <button className={ui.small} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Bỏ</button>
              </div>
            ))}
            {BigInt(f.balance) >= 0n && <div className="flex items-center justify-between gap-2">
              <button className={ui.small} onClick={() => setRows([...rows, { folioId: f.id, method: 'CARD', amount: left > 0n ? left.toString() : '', reference: '' }])}>Thêm hình thức</button>
              <span className={cn('tabular-nums text-xs', left === 0n ? 'text-success' : 'text-destructive')}>{left === 0n ? 'Đã đủ' : left > 0n ? `Thiếu ${vnd(left.toString())}` : `Thừa ${vnd((-left).toString())}`}</span>
            </div>}
          </div>
        ))}
      </div>
      <CashShiftHint cash={rows.some((x) => x.method === 'CASH')} reservationId={r.id} />
      <DialogFooter><GuardButton className={ui.primary} disabled={pending || !nightsOk || (openIncidents > 0 && !ack)} missing={[!ok]} onClick={() => onSave(rows.map(({ reference, ...x }) => (reference ? { ...x, reference } : x)), openIncidents > 0 && ack, nights.length > 0 ? reason.trim() : undefined)}>{rows.length ? 'Thu tiền và trả phòng' : 'Trả phòng'}</GuardButton></DialogFooter>
    </>
  );
}

/**
 * Lối vào ngoài trang đặt phòng: mở hộp theo mã đặt phòng, tự đọc folio và sự cố còn mở rồi dùng đúng CheckOutForm.
 * `id` = null thì đóng. Trả phòng xong gọi onDone (mặc định làm mới trang đang xem).
 */
export function CheckOutDialog({ id, onClose, onDone }: { id: string | null; onClose: () => void; onDone?: () => void }) {
  const router = useRouter();
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [ctx, setCtx] = useState<{ r: ReservationOverview; openIncidents: number } | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async (rid: string) => {
    const x = await checkoutContext(rid);
    if (x.error || !x.data) return setErr(x.error ?? 'Không đọc được đặt phòng');
    setCtx(x.data);
  }, []);
  useEffect(() => {
    setCtx(null);
    setErr('');
    if (id) void load(id);
  }, [id, load]);
  return (
    <Dialog open={id !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="checkout-dialog">
        {!ctx && !err && <><DialogHeader><DialogTitle>Trả phòng</DialogTitle><DialogDescription>Đang đọc folio của đặt phòng.</DialogDescription></DialogHeader><p className="flex items-center gap-2 py-6 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" aria-hidden />Đang đọc số còn nợ…</p></>}
        {!ctx && err && <DialogHeader><DialogTitle>Trả phòng</DialogTitle><DialogDescription>Chưa mở được hộp trả phòng.</DialogDescription></DialogHeader>}
        {ctx && (
          <>
            <p className="text-sm font-medium" data-testid="checkout-who">{ctx.r.code} · {ctx.r.guest.fullName}</p>
            <CheckOutForm
              r={ctx.r}
              pending={pending}
              openIncidents={ctx.openIncidents}
              onOpenFolio={() => { onClose(); router.push(`/reservations/${ctx.r.id}#folio`); }}
              onCharge={(body) => start(async () => { setErr(''); const x = await chargeRoomNights(ctx.r.id, body); if (x.error) return setErr(x.error); await load(ctx.r.id); })}
              onSave={async (payments, ack, waive) => {
                if (!(await ask({ action: 'fo.checkout', subject: `${ctx.r.code} · ${ctx.r.guest.fullName}`, ...(waive ? { details: [`Miễn tiền phòng: ${waive}`] } : {}) }))) return;
                start(async () => {
                  setErr('');
                  const x = await checkOut(ctx.r.id, payments, ack, waive);
                  if (x.error) { setErr(x.error); return void load(ctx.r.id); }
                  onClose();
                  (onDone ?? (() => router.refresh()))();
                });
              }}
            />
          </>
        )}
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      </DialogContent>
    </Dialog>
  );
}
