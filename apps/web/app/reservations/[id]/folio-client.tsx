'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { OPEN_FOLIO } from './open-folio';
import { DateInput } from '@/components/pms/date-input';
import { newId } from '@/lib/uuid';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { useEffect, useState, useTransition } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useRouter } from 'next/navigation';
import { ChevronDown, Printer } from 'lucide-react';
import { vnd, type FolioDetail } from '@/lib/api';
import { Money } from '@/components/pms/layout';
import { dm } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { arAgents } from '@/app/fnb/actions';
import { addAdjustment, addCharge, addPayment, closeAdjustment, folioDetail, folioLoyalty, folioVietQr, fxAdjust, transferItems, voidLine, voidPayment, type FolioLoyalty } from '../actions';
import { useDiscardGuard, useUnsavedChanges } from '@/components/pms/unsaved';
import { PrintPreviewDialog, type PrintDoc } from '@/components/pms/print-preview';
import { CashShiftHint } from '@/components/pms/cash-shift-hint';
const FX = ['USD', 'EUR', 'AUD', 'KRW', 'JPY', 'CNY'];
const FX_METHODS = ['CASH', 'CARD', 'BANK_TRANSFER'];

const METHODS = [['CASH', 'Tiền mặt'], ['BANK_TRANSFER', 'Chuyển khoản'], ['CARD', 'Thẻ'], ['VIETQR', 'VietQR'], ['EWALLET', 'Ví điện tử'], ['CITY_LEDGER', 'Công nợ đối tác'], ['GIFT_VOUCHER', 'Phiếu quà tặng'], ['LOYALTY', 'Điểm thưởng']] as const;
const DEPTS = [['MINIBAR', 'Minibar'], ['LAUNDRY', 'Giặt là'], ['TRANSFER', 'Đưa đón'], ['TOUR', 'Tour'], ['EXTRA_BED', 'Giường phụ'], ['EARLY_CHECKIN', 'Nhận phòng sớm'], ['LATE_CHECKOUT', 'Trả phòng muộn'], ['DAMAGE', 'Bồi thường hư hỏng'], ['MISC', 'Thu khác']] as const;
const METHOD_LABEL = Object.fromEntries(METHODS) as Record<string, string>;

/** Folio của đặt phòng: xem phát sinh, thanh toán; ghi thêm dịch vụ và thu tiền. */
export function FolioPanel({ folioId, resId, label, adjustment = null, open: isOpen, others = [], depositAllowed = false, locked = false, defaultOpen = false }: { folioId: string; resId: string; label: string; /** Folio điều chỉnh sau trả phòng: lý do */ adjustment?: string | null; open: boolean; others?: { id: string; label: string }[]; depositAllowed?: boolean; /** Đặt phòng đã trả phòng: khoá huỷ, chuyển dòng (rà giao diện 13/12) */ locked?: boolean; /** Mở sẵn (ngăn xem nhanh folio) */ defaultOpen?: boolean }) {
  const router = useRouter();
  const [show, setShow] = useState(defaultOpen);
  const [f, setF] = useState<FolioDetail | null>(null);
  const [err, setErr] = useState('');
  // khoá chống ghi trùng: giữ nguyên khi bấm lại (mạng chậm, bấm hai lần), đổi sau mỗi lần ghi thành công
  const [idem, setIdem] = useState(() => newId());
  const [pay, setPay] = useState({ method: 'CASH', agentId: '', cardScheme: '', amount: '', reference: '', isDeposit: false, currency: 'VND', foreignAmount: '', vndAmount: '', override: false, overrideReason: '' });
  const [wallet, setWallet] = useState<FolioLoyalty | { error: string } | null>(null);
  // 15/12: chuyển công nợ đối tác cần chọn đối tác (trước đây không có ô chọn nên chỉ chạy khi đặt phòng đã gắn đối tác)
  const [agents, setAgents] = useState<{ id: string; code: string; name: string }[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [to, setTo] = useState(others[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const pick = (id: string) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [chg, setChg] = useState({ department: 'MINIBAR', gross: '', description: '' });
  const [adj, setAdj] = useState({ department: 'ROOM', sign: '+', gross: '', description: '', serviceDate: '' });
  const [pending, start] = useTransition();
  const [printDoc, setPrintDoc] = useState<PrintDoc | null>(null);
  const ask = useConfirm();
  const allow = useCan();
  const canVoid = allow('CH.VOID'), canMove = allow('CH.TRANSFER') && others.length > 0, canPay = allow('CH.PAYMENT'), canPost = allow('CH.POST'), canFx = allow('CH.FX.ADJUST'), canLoyOverride = allow('LOY.VELOCITY'), canAdjust = allow('CH.REBATE');
  // Phase 36: số tiền, dịch vụ đang nhập dở thì hỏi lại trước khi rời màn hình
  useUnsavedChanges(!!(pay.amount || pay.foreignAmount || pay.reference || chg.gross || chg.description), `Thu tiền / ghi dịch vụ folio ${label}`);
  const discard = useDiscardGuard();
  const load = () =>
    start(async () => {
      const x = await folioDetail(folioId);
      if (x.error) setErr(x.error);
      else setF(x.data ?? null);
    });
  // Mở sẵn trong ngăn xem nhanh: tải ngay khi hiện
  useEffect(() => {
    if (defaultOpen) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Hộp Trả phòng gọi mở folio này để hoàn tiền dư. Chỉ khi đó mới mời hoàn: lúc khách đang ở, số âm thường là tiền cọc
  const [refunding, setRefunding] = useState(false);
  useEffect(() => {
    const onOpen = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== folioId) return;
      setRefunding(true);
      setShow(true);
      load();
    };
    window.addEventListener(OPEN_FOLIO, onOpen);
    return () => window.removeEventListener(OPEN_FOLIO, onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folioId]);
  const toggle = async () => {
    if (show && !(await discard(!!(pay.amount || pay.foreignAmount || pay.reference || chg.gross || chg.description), `Folio ${label}`))) return;
    if (show) { setPay((p) => ({ ...p, amount: '', foreignAmount: '', vndAmount: '', reference: '' })); setChg((c) => ({ ...c, gross: '', description: '' })); }
    setShow((v) => !v);
    if (!f) load();
  };
  const act = (fn: () => Promise<{ error?: string }>, reset?: () => void) =>
    start(async () => {
      setErr('');
      const x = await fn();
      if (x.error) return setErr(x.error);
      reset?.();
      setSel(new Set());
      const d = await folioDetail(folioId);
      if (d.data) setF(d.data);
      router.refresh();
    });
  // Số còn phải thu đúng bằng số dư folio (VietQR một chạm)
  const due = f && /^-?\d+$/.test(String(f.totals.balance)) ? BigInt(String(f.totals.balance)) : 0n;

  return (
    <section id={`folio-${folioId}`} className="scroll-mt-20 rounded-xl border bg-card">
      <button type="button" onClick={toggle} aria-expanded={show} className="flex w-full items-center justify-between p-4 text-left">
        <span className="font-medium">Folio {label}{!isOpen && <span className="ml-2 text-xs font-normal text-muted-foreground">đã đóng</span>}</span>
        <ChevronDown className={cn('size-4 transition-transform', show && 'rotate-180')} />
      </button>
      {show && (
        <div className="space-y-4 border-t p-4">
          {!f ? (
            err ? <p className="text-sm text-destructive">{err}</p> : (
              <div className="space-y-2" role="status" aria-label="Đang tải folio">
                {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-7 w-full" />)}
              </div>
            )
          ) : (
            <>
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <tbody>
                  {f.lines.map((l) => {
                    const can = isOpen && !locked && (canVoid || canMove) && l.type === 'CHARGE' && !l.cancelled;
                    return (
                      <tr key={l.id} className={cn('border-b last:border-0', l.cancelled && 'text-muted-foreground line-through')}>
                        <td className="w-8 py-1.5">{can && <input type="checkbox" className="size-4" aria-label={`Chọn ${l.description}`} checked={sel.has('L' + l.id)} onChange={() => pick('L' + l.id)} />}</td>
                        <td className="w-14 py-1.5 text-xs tabular-nums text-muted-foreground">{dm(l.businessDate)}</td>
                        <td className="py-1.5">{l.description}{l.nightAuditId && <span className="ml-1 text-2xs text-muted-foreground no-underline">đã chốt</span>}</td>
                        <td className="py-1.5 text-right"><Money value={l.gross} /></td>
                      </tr>
                    );
                  })}
                  {f.payments.map((p) => {
                    const can = isOpen && !locked && (canVoid || canMove) && !p.reversalOfId && !p.cancelled;
                    return (
                      <tr key={p.id} className={cn('border-b text-success last:border-0', p.cancelled && 'text-muted-foreground line-through')}>
                        <td className="w-8 py-1.5">{can && <input type="checkbox" className="size-4" aria-label="Chọn khoản thu" checked={sel.has('P' + p.id)} onChange={() => pick('P' + p.id)} />}</td>
                        <td className="w-14 py-1.5 text-xs tabular-nums">{dm(p.businessDate)}</td>
                        <td className="py-1.5">{p.isDeposit ? 'Đặt cọc' : Number(p.amount) < 0 ? 'Hoàn / huỷ thu' : 'Thanh toán'} {METHOD_LABEL[p.method] ?? p.method}{p.currency && p.currency !== 'VND' && ` · ${p.foreignAmount} ${p.currency}`}{p.reference && ` · ${p.reference}`}</td>
                        <td className="py-1.5 text-right"><Money value={String(-BigInt(p.amount))} /></td>
                      </tr>
                    );
                  })}
                  {f.lines.length + f.payments.length === 0 && <tr><td colSpan={4} className="py-2 text-sm text-muted-foreground">Chưa có phát sinh. Tiền phòng ghi mỗi đêm khi chạy kiểm toán đêm.</td></tr>}
                </tbody>
              </table></div>
              {sel.size > 0 && (
                <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                  <span className="w-full text-sm text-foreground">Đã chọn {sel.size} dòng</span>
                  <label className="min-w-40 flex-1">Lý do<input className={ui.input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do (tối thiểu 10 ký tự khi huỷ)" /></label>
                  {canMove && (
                    <>
                      <label className="min-w-36">Chuyển sang<select className={ui.input} value={to} onChange={(e) => setTo(e.target.value)}>{others.map((o) => <option key={o.id} value={o.id}>Folio {o.label}</option>)}</select></label>
                      <button className={ui.small} disabled={pending || !to} onClick={async () => { if (!(await ask({ action: 'ch.transfer', subject: `${sel.size} dòng sang folio ${others.find((o) => o.id === to)?.label ?? ''}` }))) return; act(() => transferItems(folioId, resId, { toFolioId: to, lineIds: [...sel].filter((x) => x[0] === 'L').map((x) => x.slice(1)), paymentIds: [...sel].filter((x) => x[0] === 'P').map((x) => x.slice(1)), reason: reason.trim() || undefined }), () => setReason('')); }}>Chuyển</button>
                    </>
                  )}
                  {canVoid && <GuardButton
                    className={cn(ui.small, 'text-destructive')}
                    disabled={pending} missing={[reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']}
                    title={reason.trim().length < 10 ? 'Ghi lý do tối thiểu 10 ký tự' : undefined}
                    onClick={() =>
                      act(async () => {
                        for (const x of sel) {
                          const r = x[0] === 'L' ? await voidLine(x.slice(1), resId, reason.trim()) : await voidPayment(folioId, x.slice(1), resId, reason.trim());
                          if (r.error) return r;
                        }
                        return {};
                      }, () => setReason(''))
                    }
                  >Huỷ trong ngày</GuardButton>}
                  <p className="w-full">Huỷ chỉ áp dụng cho dòng chưa chốt kiểm toán đêm; dòng đã chốt nhờ kế toán giảm trừ. Dòng đã chốt khi chuyển sẽ ghi một dòng âm và một dòng dương ở ngày hôm nay.</p>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 border-t pt-2 text-sm font-medium">
                <span>Số dư</span>
                <span className="flex items-center gap-3">
                  {/* In folio giao khách: đã trả phòng là bản chốt, đang ở là bảng kê đến ngày kinh doanh */}
                  <button type="button" onClick={() => setPrintDoc({ title: `Folio ${label}`, href: `/reservations/${resId}/folio?f=${folioId}`, langs: true })} className="inline-flex items-center gap-1 text-xs font-normal text-primary hover:underline"><Printer className="size-3.5" />In folio</button>
                  <PrintPreviewDialog doc={printDoc} onClose={() => setPrintDoc(null)} />
                  <Money value={String(f.totals.balance)} />
                </span>
              </div>
              {adjustment && <p className="text-xs text-muted-foreground">Folio điều chỉnh sau trả phòng · {adjustment}</p>}
              {adjustment && isOpen && canAdjust && (
                <div className="space-y-2 rounded-lg border p-3">
                  <div className="text-sm font-medium">Ghi điều chỉnh</div>
                  <select className={ui.input} value={adj.department} onChange={(e) => setAdj({ ...adj, department: e.target.value })} aria-label="Bộ phận">{[['ROOM', 'Tiền phòng'], ['FB_FOOD', 'Đồ ăn'], ['FB_BEVERAGE', 'Đồ uống'], ...DEPTS].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  <div className="flex gap-2">
                    <select className={cn(ui.input, 'w-36')} value={adj.sign} onChange={(e) => setAdj({ ...adj, sign: e.target.value })} aria-label="Tăng hay giảm"><option value="+">Thu thêm</option><option value="-">Giảm</option></select>
                    <input className={ui.input} inputMode="numeric" placeholder="Số tiền đã gồm phí và VAT" value={groupDigits(adj.gross)} onChange={(e) => setAdj({ ...adj, gross: e.target.value.replace(/\D/g, '') })} aria-label="Số tiền điều chỉnh" />
                  </div>
                  <input className={ui.input} placeholder="Mô tả (ví dụ: ăn uống bỏ sót 24/12)" value={adj.description} onChange={(e) => setAdj({ ...adj, description: e.target.value })} aria-label="Mô tả điều chỉnh" />
                  <label className="block text-xs text-muted-foreground">Ngày khách dùng dịch vụ (để trống là đêm cuối), dùng để lấy đúng thuế suất<DateInput className={ui.input} value={adj.serviceDate} onChange={(e) => setAdj({ ...adj, serviceDate: e.target.value })} /></label>
                  <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending || adj.gross === '0'} missing={[!adj.gross && 'số tiền', adj.description.trim().length < 3 && 'mô tả (ít nhất 3 ký tự)']} onClick={() => act(() => addAdjustment(folioId, resId, { department: adj.department, gross: `${adj.sign === '-' ? '-' : ''}${adj.gross}`, description: adj.description.trim(), ...(adj.serviceDate ? { serviceDate: adj.serviceDate } : {}) }, idem), () => { setIdem(newId()); setAdj({ ...adj, gross: '', description: '' }); })}>Ghi điều chỉnh</GuardButton>
                  {String(f.totals.balance) === '0' && <button type="button" className={cn(ui.ghost, 'w-full')} disabled={pending} onClick={() => act(() => closeAdjustment(folioId, resId))}>Đóng folio điều chỉnh (không xuất hoá đơn mới)</button>}
                </div>
              )}
              {locked && isOpen && !adjustment && <p className="text-xs text-muted-foreground">Khách đã trả phòng: không huỷ, chuyển dòng ở đây. Cần điều chỉnh thì nhờ kế toán giảm trừ.</p>}
              {isOpen && canPay && due > 0n && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
                  <span>Còn phải thu <span className="font-semibold tabular-nums">{vnd(String(due))} ₫</span></span>
                  <button type="button" className={ui.primary} disabled={pending} onClick={() => start(async () => {
                    setErr('');
                    const r = await folioVietQr(folioId);
                    if (r.error || !r.data) return setErr(r.error ?? 'Không tạo được mã VietQR');
                    window.open(`/pay/${r.data.paymentRef}`, '_blank', 'noopener');
                  })}>Thanh toán VietQR</button>
                </div>
              )}
              {refunding && isOpen && canPay && due < 0n && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
                  <span>Khách trả dư <span className="font-semibold tabular-nums">{vnd(String(-due))} ₫</span></span>
                  <button type="button" className={ui.primary} disabled={pending} onClick={() => setPay({ ...pay, currency: 'VND', method: 'CASH', amount: String(due), foreignAmount: '', vndAmount: '', isDeposit: false })}>Hoàn tiền dư</button>
                </div>
              )}
              {f.einvoice && (
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Hoá đơn điện tử</span>
                  <span>{{ NOT_ISSUED: f.einvoice.pending ? 'Đang gửi' : 'Chưa xuất', ISSUED: 'Đã xuất', ADJUSTED: 'Đã điều chỉnh / thay thế', CANCELLED: 'Đã bị thay thế' }[f.einvoice.einvoiceStatus]}{f.einvoice.einvoiceNumber ? ` · ${f.einvoice.einvoiceSerial} số ${f.einvoice.einvoiceNumber}` : ''}</span>
                </div>
              )}
              {isOpen && (canPay || canPost) && (
                <div className="grid gap-4 md:grid-cols-2">
                  {canPay && <div className="space-y-2 rounded-lg border p-3">
                    <div className="text-sm font-medium">Thu tiền</div>
                    <div className="flex gap-2">
                      <select className={ui.input} value={pay.method} onChange={(e) => { setPay({ ...pay, method: e.target.value }); if (e.target.value === 'LOYALTY' && !wallet) folioLoyalty(folioId).then((x) => setWallet(x.data ?? { error: x.error ?? 'Không tải được ví điểm' })); if (e.target.value === 'CITY_LEDGER' && agents === null) arAgents().then((x) => setAgents(x.data ?? [])); }} aria-label="Hình thức">{METHODS.filter(([v]) => pay.currency === 'VND' || FX_METHODS.includes(v)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                      <select className={cn(ui.input, 'w-28')} value={pay.currency} onChange={(e) => setPay({ ...pay, currency: e.target.value, method: e.target.value === 'VND' || FX_METHODS.includes(pay.method) ? pay.method : 'CASH' })} aria-label="Loại tiền">{['VND', ...FX].map((c) => <option key={c}>{c}</option>)}</select>
                    </div>
                    {pay.currency === 'VND' ? (
                      <input className={ui.input} inputMode="numeric" placeholder="Số tiền (VND)" value={groupDigits(pay.amount)} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/[^\d-]/g, '') })} aria-label="Số tiền" />
                    ) : (
                      <>
                        <input className={ui.input} inputMode="decimal" placeholder={`Số tiền (${pay.currency})`} value={pay.foreignAmount} onChange={(e) => setPay({ ...pay, foreignAmount: e.target.value.replace(/[^\d.]/g, '') })} aria-label="Số tiền ngoại tệ" />
                        {pay.method !== 'CASH' && <input className={ui.input} inputMode="numeric" placeholder="Số VND ngân hàng ghi có (tuỳ chọn)" value={groupDigits(pay.vndAmount)} onChange={(e) => setPay({ ...pay, vndAmount: e.target.value.replace(/\D/g, '') })} aria-label="Số VND ngân hàng ghi có" />}
                        <p className="text-2xs text-muted-foreground">Quy đổi theo tỷ giá kế toán nhập gần nhất (trong 7 ngày). Thẻ, chuyển khoản: nhập số VND ngân hàng thực ghi có để folio khớp sao kê. Chưa có tỷ giá thì hệ thống báo lỗi.</p>
                      </>
                    )}
                    <CashShiftHint cash={pay.method === 'CASH'} reservationId={resId} />
                    {pay.method === 'LOYALTY' && (
                      <p className="text-xs text-muted-foreground">
                        {!wallet ? 'Đang tải ví điểm…' : 'error' in wallet ? <span className="text-destructive">{wallet.error}</span> : !wallet.enabled ? 'Điểm thưởng đang tắt.' : !wallet.member.guestId ? 'Folio chưa gắn khách thành viên.' : <>Ví của {wallet.member.fullName} ({wallet.member.phone}): {Number(wallet.member.points).toLocaleString('vi-VN')} điểm = {vnd(wallet.member.value)} ₫. Số tiền phải là bội số của {vnd(wallet.pointValue)} ₫.</>}
                      </p>
                    )}
                    {pay.method === 'LOYALTY' && canLoyOverride && (
                      <div className="space-y-1 text-sm">
                        <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={pay.override} onChange={(e) => setPay({ ...pay, override: e.target.checked })} />Cho dùng điểm vượt trần trong ngày (quản lý)</label>
                        {pay.override && <input className={ui.input} placeholder="Lý do cho phép (tối thiểu 10 ký tự)" value={pay.overrideReason} onChange={(e) => setPay({ ...pay, overrideReason: e.target.value })} aria-label="Lý do cho dùng điểm vượt trần" />}
                      </div>
                    )}
                    {pay.method === 'CITY_LEDGER' && (
                      <select className={ui.input} value={pay.agentId} onChange={(e) => setPay({ ...pay, agentId: e.target.value })} aria-label="Đối tác nhận công nợ">
                        <option value="">{agents === null ? 'Đang tải đối tác…' : agents.length ? 'Đối tác của đặt phòng (hoặc chọn đối tác khác)' : 'Chưa có đối tác công nợ: thêm ở Kinh doanh'}</option>
                        {agents?.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                      </select>
                    )}
                    {pay.method === 'CARD' && <select className={ui.input} value={pay.cardScheme} onChange={(e) => setPay({ ...pay, cardScheme: e.target.value })} aria-label="Loại thẻ"><option value="">Loại thẻ (để tính phí)</option>{['VISA', 'MASTERCARD', 'JCB', 'AMEX', 'UNIONPAY', 'NAPAS'].map((c) => <option key={c}>{c}</option>)}</select>}
                    <input className={ui.input} placeholder={pay.method === 'GIFT_VOUCHER' ? 'Mã phiếu quà tặng (GV-…)' : 'Tham chiếu (số giao dịch, số biên lai)'} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} aria-label={pay.method === 'GIFT_VOUCHER' ? 'Mã phiếu quà tặng' : 'Tham chiếu'} />
                    {depositAllowed && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={pay.isDeposit} onChange={(e) => setPay({ ...pay, isDeposit: e.target.checked })} />Tiền đặt cọc</label>}
                    <div className="flex gap-2">
                      {String(f.totals.balance) !== '0' && !String(f.totals.balance).startsWith('-') && <button type="button" className={ui.ghost} onClick={() => setPay({ ...pay, amount: String(f.totals.balance) })}>Thu đủ</button>}
                      <button className={cn(ui.primary, 'flex-1')} disabled={pending || (pay.currency === 'VND' ? !/^-?\d+$/.test(pay.amount) || pay.amount === '0' : !/^\d+(\.\d{1,2})?$/.test(pay.foreignAmount) || Number(pay.foreignAmount) <= 0)} onClick={async () => { const refund = pay.currency === 'VND' && pay.amount.startsWith('-') && !(pay.method === 'LOYALTY' && pay.override); const ok = refund ? await ask({ action: 'ch.refund', subject: `Hoàn ${vnd(pay.amount.slice(1))} cho khách${pay.method === 'CASH' ? ' bằng tiền mặt' : ''}`, details: ['Ghi nhật ký nhạy cảm, kiểm soát thu đối chiếu cuối ngày.'] }) : {}; if (!ok) return; act(() => addPayment(folioId, resId, pay.currency === 'VND' ? (pay.method === 'GIFT_VOUCHER' ? { method: pay.method, amount: pay.amount, voucherCode: pay.reference.trim() } : { method: pay.method, amount: pay.amount, reference: pay.reference || undefined, ...(pay.method === 'CITY_LEDGER' && pay.agentId ? { agentId: pay.agentId } : {}), isDeposit: pay.isDeposit || undefined, reason: pay.method === 'LOYALTY' && pay.override ? pay.overrideReason.trim() : ok.reason, ...(pay.method === 'LOYALTY' && pay.override ? { loyaltyVelocityOverride: true } : {}), ...(pay.method === 'CARD' && pay.cardScheme ? { cardScheme: pay.cardScheme } : {}) }) : { method: pay.method, ...(pay.method === 'CARD' && pay.cardScheme ? { cardScheme: pay.cardScheme } : {}), currency: pay.currency, foreignAmount: pay.foreignAmount, ...(pay.vndAmount && pay.method !== 'CASH' ? { vndAmount: pay.vndAmount } : {}), reference: pay.reference || undefined, isDeposit: pay.isDeposit || undefined }, idem), () => { setIdem(newId()); setPay({ ...pay, agentId: '', amount: '', foreignAmount: '', vndAmount: '', reference: '', isDeposit: false, override: false, overrideReason: '' }); }); }}>{pay.currency === 'VND' && pay.amount.startsWith('-') ? `Ghi hoàn ${groupDigits(pay.amount.slice(1))} ₫ cho khách` : 'Ghi thanh toán'}</button>
                    </div>
                    {canFx && f.payments.some((p) => p.currency && p.currency !== 'VND') && String(f.totals.balance) !== '0' && Math.abs(Number(f.totals.balance)) <= 200000 && (
                      <button type="button" className={cn(ui.ghost, 'w-full')} disabled={pending} onClick={async () => {
                        const bal = Number(f.totals.balance);
                        const ok = await ask({ action: 'ch.fx_adjust', subject: `${bal > 0 ? 'Lỗ' : 'Lãi'} chênh lệch tỷ giá ${vnd(String(Math.abs(bal)))}`, details: [bal > 0 ? 'Khách trả thiếu do tỷ giá: ghi chi phí tài chính (TK 635).' : 'Khách trả thừa do tỷ giá: ghi doanh thu tài chính (TK 515).', 'Không VAT, không phí phục vụ, không lên hoá đơn. Folio về 0.'] });
                        if (ok?.reason) act(() => fxAdjust(folioId, resId, ok.reason!));
                      }}>Khép chênh lệch tỷ giá ({vnd(String(Math.abs(Number(f.totals.balance))))})</button>
                    )}
                  </div>}
                  {canPost && !adjustment && <div className="space-y-2 rounded-lg border p-3">
                    <div className="text-sm font-medium">Ghi dịch vụ</div>
                    <select className={ui.input} value={chg.department} onChange={(e) => setChg({ ...chg, department: e.target.value })} aria-label="Loại dịch vụ">{DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    <input className={ui.input} placeholder="Mô tả" value={chg.description} onChange={(e) => setChg({ ...chg, description: e.target.value })} aria-label="Mô tả" />
                    <input className={ui.input} inputMode="numeric" placeholder="Số tiền đã gồm phí và VAT" value={groupDigits(chg.gross)} onChange={(e) => setChg({ ...chg, gross: e.target.value.replace(/\D/g, '') })} aria-label="Số tiền" />
                    <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[!chg.gross && 'số tiền', !chg.description.trim() && 'mô tả']} onClick={() => act(() => addCharge(folioId, resId, { department: chg.department, gross: chg.gross, description: chg.description.trim() }, idem), () => { setIdem(newId()); setChg({ ...chg, gross: '', description: '' }); })}>Ghi vào folio</GuardButton>
                  </div>}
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
