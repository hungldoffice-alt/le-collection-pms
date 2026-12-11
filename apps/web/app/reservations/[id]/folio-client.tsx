'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import type { FolioDetail } from '@/lib/api';
import { Money } from '@/components/pms/layout';
import { dm } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addCharge, addPayment, folioDetail } from '../actions';

const METHODS = [['CASH', 'Tiền mặt'], ['BANK_TRANSFER', 'Chuyển khoản'], ['CARD', 'Thẻ'], ['VIETQR', 'VietQR'], ['EWALLET', 'Ví điện tử'], ['CITY_LEDGER', 'Công nợ đối tác']] as const;
const DEPTS = [['MINIBAR', 'Minibar'], ['LAUNDRY', 'Giặt là'], ['TRANSFER', 'Đưa đón'], ['TOUR', 'Tour'], ['EXTRA_BED', 'Giường phụ'], ['EARLY_CHECKIN', 'Nhận phòng sớm'], ['LATE_CHECKOUT', 'Trả phòng muộn'], ['DAMAGE', 'Bồi thường hư hỏng'], ['MISC', 'Thu khác']] as const;
const METHOD_LABEL = Object.fromEntries(METHODS) as Record<string, string>;

/** Folio của đặt phòng: xem phát sinh, thanh toán; ghi thêm dịch vụ và thu tiền. */
export function FolioPanel({ folioId, resId, label, open: isOpen }: { folioId: string; resId: string; label: string; open: boolean }) {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const [f, setF] = useState<FolioDetail | null>(null);
  const [err, setErr] = useState('');
  const [pay, setPay] = useState({ method: 'CASH', amount: '', reference: '' });
  const [chg, setChg] = useState({ department: 'MINIBAR', gross: '', description: '' });
  const [pending, start] = useTransition();
  const load = () =>
    start(async () => {
      const x = await folioDetail(folioId);
      if (x.error) setErr(x.error);
      else setF(x.data ?? null);
    });
  const toggle = () => {
    setShow((v) => !v);
    if (!f) load();
  };
  const act = (fn: () => Promise<{ error?: string }>, reset?: () => void) =>
    start(async () => {
      setErr('');
      const x = await fn();
      if (x.error) return setErr(x.error);
      reset?.();
      const d = await folioDetail(folioId);
      if (d.data) setF(d.data);
      router.refresh();
    });

  return (
    <section className="rounded-xl border bg-card">
      <button type="button" onClick={toggle} aria-expanded={show} className="flex w-full items-center justify-between p-4 text-left">
        <span className="font-medium">Folio {label}{!isOpen && <span className="ml-2 text-xs font-normal text-muted-foreground">đã đóng</span>}</span>
        <ChevronDown className={cn('size-4 transition-transform', show && 'rotate-180')} />
      </button>
      {show && (
        <div className="space-y-4 border-t p-4">
          {!f ? (
            <p className="text-sm text-muted-foreground">{err || 'Đang tải…'}</p>
          ) : (
            <>
              <table className="w-full text-sm">
                <tbody>
                  {f.lines.map((l) => (
                    <tr key={l.id} className="border-b last:border-0">
                      <td className="w-14 py-1.5 text-xs tabular-nums text-muted-foreground">{dm(l.businessDate)}</td>
                      <td className="py-1.5">{l.description}</td>
                      <td className="py-1.5 text-right"><Money value={l.gross} /></td>
                    </tr>
                  ))}
                  {f.payments.map((p) => (
                    <tr key={p.id} className="border-b text-success last:border-0">
                      <td className="w-14 py-1.5 text-xs tabular-nums">{dm(p.businessDate)}</td>
                      <td className="py-1.5">Thanh toán {METHOD_LABEL[p.method] ?? p.method}{p.reference && ` · ${p.reference}`}</td>
                      <td className="py-1.5 text-right"><Money value={'-' + p.amount} /></td>
                    </tr>
                  ))}
                  {f.lines.length + f.payments.length === 0 && <tr><td className="py-2 text-sm text-muted-foreground">Chưa có phát sinh. Tiền phòng ghi mỗi đêm khi chạy Night Audit.</td></tr>}
                </tbody>
              </table>
              <div className="flex justify-between border-t pt-2 text-sm font-medium"><span>Số dư</span><Money value={String(f.totals.balance)} /></div>
              {isOpen && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2 rounded-lg border p-3">
                    <div className="text-sm font-medium">Thu tiền</div>
                    <select className={ui.input} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} aria-label="Hình thức">{METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    <input className={ui.input} inputMode="numeric" placeholder="Số tiền (VND)" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/[^\d-]/g, '') })} aria-label="Số tiền" />
                    <input className={ui.input} placeholder="Tham chiếu (số giao dịch, số biên lai)" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} aria-label="Tham chiếu" />
                    <div className="flex gap-2">
                      {String(f.totals.balance) !== '0' && !String(f.totals.balance).startsWith('-') && <button type="button" className={ui.ghost} onClick={() => setPay({ ...pay, amount: String(f.totals.balance) })}>Thu đủ</button>}
                      <button className={cn(ui.primary, 'flex-1')} disabled={pending || !/^-?\d+$/.test(pay.amount) || pay.amount === '0'} onClick={() => act(() => addPayment(folioId, resId, { method: pay.method, amount: pay.amount, reference: pay.reference || undefined }), () => setPay({ ...pay, amount: '', reference: '' }))}>Ghi thanh toán</button>
                    </div>
                  </div>
                  <div className="space-y-2 rounded-lg border p-3">
                    <div className="text-sm font-medium">Ghi dịch vụ</div>
                    <select className={ui.input} value={chg.department} onChange={(e) => setChg({ ...chg, department: e.target.value })} aria-label="Loại dịch vụ">{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    <input className={ui.input} placeholder="Mô tả" value={chg.description} onChange={(e) => setChg({ ...chg, description: e.target.value })} aria-label="Mô tả" />
                    <input className={ui.input} inputMode="numeric" placeholder="Số tiền đã gồm phí và VAT" value={chg.gross} onChange={(e) => setChg({ ...chg, gross: e.target.value.replace(/\D/g, '') })} aria-label="Số tiền" />
                    <button className={cn(ui.primary, 'w-full')} disabled={pending || !chg.gross || !chg.description.trim()} onClick={() => act(() => addCharge(folioId, resId, { department: chg.department, gross: chg.gross, description: chg.description.trim() }), () => setChg({ ...chg, gross: '', description: '' }))}>Ghi vào folio</button>
                  </div>
                </div>
              )}
              {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
            </>
          )}
        </div>
      )}
    </section>
  );
}
