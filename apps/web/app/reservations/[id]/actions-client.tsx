'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { codeLabel } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useCheckIn } from '@/components/pms/check-in';
import { NumInput } from '@/components/ui/num-input';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Availability, ReservationOverview } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Ellipsis, LogIn, LogOut, Printer, ReceiptText, Undo2 } from 'lucide-react';
import { OPEN_FOLIO } from './open-folio';
import { FolioPanel } from './folio-client';
import { PrintPreviewDialog, type PrintDoc } from '@/components/pms/print-preview';
import { groupCardHref } from '@/lib/group-card';
import { defaultPrintLang } from '@/components/pms/print-lang';
import { FolioRoutesPanel } from './folio-routes-client';
import { ui } from '@/lib/ui';
import { TENTATIVE_REASONS, fromVnInput, latestOption, toVnInput } from '@/lib/tentative';
import { cn, groupDigits } from '@/lib/utils';
import { addFolio, openAdjustmentFolio, addSharer, availability, cancelFee, cancelReservation, changeDates, walkReservation, walkOptions, type WalkOptions, chargeRoomNights, checkOut, confirmTentative, setTentativeOption, confirmWaitlist, copyReservation, moveRoom, noShow, reinstate, setExtraBed, setRate, undoCheckOut, updateReservation, type FeeQuote } from '../actions';
import { TimeInput, DateTimeInput } from '@/components/pms/time-input';

type Kind = 'edit' | 'move' | 'dates' | 'rate' | 'cancel' | 'noShow' | 'reinstate' | 'copy' | 'extraBed' | 'share' | 'checkOut' | 'undoCheckOut' | 'folio' | 'adjust' | 'walk' | 'option' | null;
const METHODS = [['CASH', 'Tiền mặt'], ['BANK_TRANSFER', 'Chuyển khoản'], ['CARD', 'Thẻ'], ['VIETQR', 'VietQR'], ['EWALLET', 'Ví điện tử'], ['CITY_LEDGER', 'Công nợ đối tác']] as const;
const HK_LABEL: Record<string, string> = { DIRTY: 'Bẩn', CLEANING: 'Đang dọn', OUT_OF_ORDER: 'Hỏng', OUT_OF_SERVICE: 'Tạm ngưng' };
const vnd = (v: string | number) => Number(v).toLocaleString('vi-VN') + ' ₫';
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Thanh thao tác theo trạng thái; mỗi thao tác sửa đổi mở một hộp thoại (trên điện thoại là bảng trượt từ đáy). */
export function ReservationActions({ header, r, sources, segments, openIncidents = 0, canChargeback = false }: { /** Tên khách, trạng thái, dòng tóm tắt: nằm cùng hàng với số còn nợ và các nút */ header: React.ReactNode; r: ReservationOverview; sources: string[]; segments: string[]; openIncidents?: number; /** Kế toán, quản lý: hồ sơ khiếu nại thẻ */ canChargeback?: boolean }) {
  const ask = useConfirm();
  const router = useRouter();
  const [open, setOpen] = useState<Kind>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string; data?: unknown }>, ok: string) =>
    start(async () => {
      setErr('');
      setMsg('');
      const x = await fn();
      if (x.error) return setErr(x.error);
      setOpen(null);
      setMsg(ok);
      router.refresh();
    });
  const can = useCan();
  const ci = useCheckIn();
  const arrivalRooms = r.rooms.map((x) => ({ number: x.number, hkStatus: x.hkStatus, ready: x.hkStatus === 'CLEAN' || x.hkStatus === 'INSPECTED' }));
  const ciState = ci.state(arrivalRooms);
  // Trạng thái đặt phòng quyết định thao tác nào hợp lệ; quyền của chức danh quyết định ai được bấm
  const edit = can('FO.RES.EDIT');
  const a = {
    ...r.actions,
    checkIn: r.actions.checkIn && can('FO.CHECKIN'),
    checkOut: r.actions.checkOut && can('FO.CHECKOUT'),
    undoCheckOut: r.actions.undoCheckOut && can('FO.CHECKOUT.UNDO'),
    edit: r.actions.edit && edit,
    moveRoom: r.actions.moveRoom && edit,
    changeDates: r.actions.changeDates && edit,
    confirmWaitlist: r.actions.confirmWaitlist && edit,
    confirm: !!r.actions.confirm && edit,
    changeOption: !!r.actions.changeOption && edit,
    walk: !!r.actions.walk && can('FO.RES.OVERBOOK'),
    extraBed: r.actions.extraBed && edit,
    share: r.actions.share && edit,
    copy: r.actions.copy && can('FO.RES.NEW'),
    reinstate: r.actions.reinstate && can('FO.RES.REINSTATE'),
    noShow: r.actions.noShow && can('FO.RES.CANCEL'),
    cancel: r.actions.cancel && can('FO.RES.CANCEL'),
  };
  const rate = r.actions.edit && can('FO.RES.RATE');
  const canAddFolio = can('CH.POST');
  const canAdjust = can('CH.REBATE') && r.status === 'CHECKED_OUT';
  const [folioOpen, setFolioOpen] = useState(false);
  // Folio tạm tính chỉ trước khi trả phòng; đang ở / đã trả phòng thì in folio (đã trả phòng: bản chốt), chọn folio trong cửa sổ in
  const stayed = r.status === 'CHECKED_IN' || r.status === 'CHECKED_OUT';
  // In chứng từ mở cửa sổ xem trước ngay trên trang (không mở tab mới); ngôn ngữ mặc định theo quốc tịch khách, đổi trong cửa sổ
  const [preview, setPreview] = useState<PrintDoc | null>(null);
  const lang = defaultPrintLang(r.guest.nationality);
  const folios = r.folios.map((f) => ({ id: f.id, label: f.label }));
  // Xác nhận đặt phòng gửi khách / đối tác: không in khi đã huỷ, không đến, danh sách chờ
  const confirmable = ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'].includes(r.status);
  const docs: PrintDoc[] = [
    ...(confirmable ? [{ title: 'Xác nhận đặt phòng', href: `/reservations/${r.id}/confirmation`, langs: true, lang }] : []),
    ...(stayed && folios.length ? [{ title: r.status === 'CHECKED_OUT' ? 'Folio (bản chốt)' : 'Folio (đến hôm nay)', href: `/reservations/${r.id}/folio`, langs: true, lang, folios, folioId: folios[0].id }] : []),
    ...(r.status !== 'CHECKED_OUT' ? [{ title: 'Folio tạm tính (pro-forma)', href: `/reservations/${r.id}/proforma`, langs: true, lang }] : []),
    { title: 'Phiếu đăng ký lưu trú', href: `/reservations/${r.id}/registration-card`, langs: true, lang, price: true },
    // Đoàn: đặt phòng thuộc sự kiện thì in cả đoàn, đặt một lần nhiều phòng thì in các phòng của đặt phòng này
    ...(confirmable && (r.event || r.rooms.length > 1) ? [{ title: 'Phiếu đăng ký theo đoàn', href: groupCardHref(r.property.id, r.event ? { event: r.event.id } : { ids: [r.id] }), langs: true, lang: 'both' as const, price: false }] : []),
    { title: 'Phiếu ăn sáng', href: `/reservations/${r.id}/breakfast` },
    ...(BigInt(r.deposit || '0') > 0n ? [{ title: 'Phiếu thu cọc', href: `/reservations/${r.id}/deposit-receipt`, langs: true, lang }] : []),
  ];
  const openFolioAllowed = canAddFolio && (r.status === 'CHECKED_IN' || r.status === 'CONFIRMED' || r.status === 'TENTATIVE');
  // Nhóm thao tác ít dùng trong nút "…": Phòng, Khách, Tiền, Khác. Mỗi dòng chỉ hiện khi trạng thái và quyền cho phép.
  type Item = { label: string; kind?: Kind; run?: () => void; destructive?: boolean };
  const groups = ([
    { title: 'Phòng', items: [a.moveRoom && { label: 'Đổi phòng', kind: 'move' }, a.changeDates && { label: r.status === 'CHECKED_IN' ? 'Gia hạn hoặc trả sớm' : 'Đổi ngày', kind: 'dates' }, a.extraBed && { label: 'Giường phụ', kind: 'extraBed' }, a.walk && { label: 'Chuyển khách sang nơi khác', kind: 'walk', destructive: true }] },
    { title: 'Khách', items: [a.edit && { label: 'Sửa thông tin', kind: 'edit' }, a.share && { label: 'Thêm khách ở chung', kind: 'share' }] },
    { title: 'Tiền', items: [rate && { label: 'Đổi giá', kind: 'rate' }, openFolioAllowed && { label: 'Mở thêm folio', kind: 'folio' }, canAdjust && { label: 'Mở folio điều chỉnh', kind: 'adjust' }] },
    { title: 'Khác', items: [a.changeOption && { label: 'Đổi hạn giữ chỗ', kind: 'option' }, a.copy && { label: 'Nhân bản đặt phòng', kind: 'copy' }, canChargeback && { label: 'Hồ sơ khiếu nại thẻ', run: () => setPreview({ title: 'Hồ sơ khiếu nại thẻ', href: `/reservations/${r.id}/chargeback` }) }, a.noShow && { label: 'Khách không đến', kind: 'noShow' }, a.cancel && { label: 'Huỷ đặt phòng', kind: 'cancel', destructive: true }] },
  ] as { title: string; items: (Item | false | undefined)[] }[]).map((g) => ({ title: g.title, items: g.items.filter((x): x is Item => !!x) })).filter((g) => g.items.length > 0);
  const debt = !r.balance.startsWith('-');
  const subject = `${r.code} · ${r.guest.fullName}`;
  const primaryCls = cn(ui.primary, 'min-w-0 flex-1 gap-2 sm:flex-none');

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-x-4 gap-y-3 sm:flex-wrap sm:items-center">
        <div className="min-w-0 flex-1">{header}</div>
        <div className="shrink-0 text-right sm:border-r sm:pr-4">
          <div className="text-xs text-muted-foreground">{debt ? 'Còn nợ' : 'Khách trả trước'}</div>
          <div className={cn('text-xl font-bold tabular-nums', !debt && 'text-success')}>{vnd(debt ? r.balance : r.balance.slice(1))}</div>
        </div>
        {/* Điện thoại: thanh nút dính đáy, trong tầm ngón cái; máy tính: cùng hàng với tên khách */}
        <div className="fixed inset-x-0 bottom-[calc(var(--lc-bottom-nav)+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 border-t bg-card/95 px-4 py-3 backdrop-blur sm:static sm:z-auto sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
          {a.confirm && <button className={primaryCls} disabled={pending} onClick={async () => { if (await ask({ action: 'fo.res_confirm', subject, details: ['Đặt phòng chuyển sang Đã xác nhận, nhận phòng được vào ngày đến.'], confirmLabel: 'Xác nhận đặt phòng', danger: false })) run(() => confirmTentative(r.id), 'Đã xác nhận đặt phòng'); }}>Xác nhận đặt phòng</button>}
          {a.checkIn && (ciState.ready || ciState.override ? (
            <button className={cn(primaryCls, !ciState.ready && 'bg-brand-secondary hover:bg-brand-secondary/90')} disabled={pending} onClick={async () => { const x = await ci.run(r.id, subject, arrivalRooms); if (x) run(async () => x, 'Đã nhận phòng'); }}>
              <LogIn className="size-4" aria-hidden />{ciState.ready ? 'Nhận phòng' : 'Nhận phòng chưa sạch'}
            </button>
          ) : (
            <button className={primaryCls} disabled title="Phòng chưa sạch: đợi buồng phòng báo sạch hoặc đổi phòng">Chờ phòng sạch</button>
          ))}
          {a.checkOut && <button className={primaryCls} disabled={pending} onClick={() => setOpen('checkOut')}><LogOut className="size-4" aria-hidden />Trả phòng</button>}
          {a.confirmWaitlist && <button className={primaryCls} disabled={pending} onClick={() => run(() => confirmWaitlist(r.id), r.overbook ? 'Đã xếp phòng trống cùng hạng' : 'Đã xác nhận, phòng đã được giữ')}>{r.overbook ? 'Xếp phòng' : 'Xác nhận đặt phòng'}</button>}
          {a.reinstate && <button className={primaryCls} onClick={() => setOpen('reinstate')}>Khôi phục</button>}
          {r.folios.length > 0 && <button type="button" className={cn(ui.ghost, 'shrink-0 gap-2')} onClick={() => setFolioOpen(true)}><ReceiptText className="size-4" aria-hidden /><span className="sm:hidden">Folio</span><span className="hidden sm:inline">Mở folio</span></button>}
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(ui.ghost, 'hidden shrink-0 gap-2 sm:inline-flex')} aria-label="In chứng từ"><Printer className="size-4" aria-hidden />In</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              {docs.map((d) => <DropdownMenuItem key={d.href} className="min-h-11" onSelect={() => setPreview(d)}>{d.title}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(ui.ghost, 'w-11 shrink-0 justify-center px-0')} aria-label="Thao tác khác"><Ellipsis className="size-4" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[70dvh] w-72 overflow-y-auto">
              {groups.map((g, i) => (
                <div key={g.title}>
                  {i > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel>{g.title}</DropdownMenuLabel>
                  {g.items.map((it) => <DropdownMenuItem key={it.label} className="min-h-11" destructive={it.destructive} onSelect={() => (it.run ? it.run() : setOpen(it.kind!))}>{it.label}</DropdownMenuItem>)}
                </div>
              ))}
              <div className="sm:hidden">
                {groups.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel>In chứng từ</DropdownMenuLabel>
                {docs.map((d) => <DropdownMenuItem key={d.href} className="min-h-11" onSelect={() => setPreview(d)}>{d.title}</DropdownMenuItem>)}
              </div>
              {r.status === 'CHECKED_OUT' && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Chỉ quản lý, trong ngày trả phòng</DropdownMenuLabel>
                  <DropdownMenuItem destructive disabled={!a.undoCheckOut || !!r.einvoiced} onSelect={() => setOpen('undoCheckOut')}>
                    <Undo2 />
                    <span className="grid">
                      Huỷ trả phòng
                      {r.einvoiced ? <span className="text-xs text-muted-foreground">Đã xuất hoá đơn điện tử: xử lý hoá đơn trước</span> : !r.actions.undoCheckOut ? <span className="text-xs text-muted-foreground">Đã qua ngày kinh doanh trả phòng</span> : !a.undoCheckOut ? <span className="text-xs text-muted-foreground">Cần quyền quản lý</span> : null}
                    </span>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <PrintPreviewDialog doc={preview} onClose={() => setPreview(null)} />
      <Sheet open={folioOpen} onOpenChange={(o) => { setFolioOpen(o); if (!o) router.refresh(); }}>
        <SheetContent wide>
          <SheetHeader>
            <SheetTitle>Folio {r.code}</SheetTitle>
            <SheetDescription>{r.guest.fullName}. Thu tiền, ghi dịch vụ, chuyển dòng ngay tại đây.</SheetDescription>
          </SheetHeader>
          {r.folios.map((f) => <FolioPanel key={f.id} folioId={f.id} resId={r.id} label={f.label} open={f.status === 'OPEN'} others={r.folios.filter((o) => o.id !== f.id && o.status === 'OPEN').map((o) => ({ id: o.id, label: o.label }))} depositAllowed={r.status === 'CONFIRMED' || r.status === 'TENTATIVE'} locked={r.status === 'CHECKED_OUT'} defaultOpen />)}
          <FolioRoutesPanel resId={r.id} folios={r.folios.map((f) => ({ id: f.id, label: f.label, status: f.status }))} editable={r.status === 'CHECKED_IN' || r.status === 'CONFIRMED' || r.status === 'TENTATIVE'} />
        </SheetContent>
      </Sheet>
      {!open && err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      {msg && <p className="text-sm text-success">{msg}</p>}

      <Dialog open={open !== null} onOpenChange={(o) => { if (!o) { setOpen(null); setErr(''); } }}>
        <DialogContent className="sm:max-w-lg">
          {open === 'edit' && <EditForm r={r} sources={sources} segments={segments} pending={pending} onSave={(body) => run(() => updateReservation(r.id, body), 'Đã lưu thông tin')} />}
          {open === 'move' && <MoveForm r={r} pending={pending} onSave={async (body) => { if (await ask({ action: 'fo.move_room', subject: `${r.code} · ${r.guest.fullName}` })) run(() => moveRoom(r.id, body), 'Đã đổi phòng'); }} />}
          {open === 'dates' && <DatesForm r={r} pending={pending} onSave={(ci, co) => run(() => changeDates(r.id, ci, co), 'Đã đổi ngày')} />}
          {open === 'rate' && <RateForm r={r} pending={pending} onSave={async (rr, rate) => { const ok = await ask({ action: 'fo.rate_override', subject: `${r.code} · ${r.guest.fullName}`, details: [`Giá mới mỗi đêm: ${Number(rate).toLocaleString('vi-VN')} VND`] }); if (ok) run(() => setRate(r.id, rr, rate, ok.reason!), 'Đã đổi giá'); }} />}
          {open === 'cancel' && <FeeForm id={r.id} kind="CANCEL" title="Huỷ đặt phòng" description="Phòng được nhả ngay. Phí huỷ (nếu có) ghi vào folio của đặt phòng." label="Lý do huỷ" min={3} cta="Huỷ đặt phòng" pending={pending} onSave={(reason, fee) => run(() => cancelReservation(r.id, reason, fee), 'Đã huỷ đặt phòng')} />}
          {open === 'reinstate' && <ConfirmForm title="Khôi phục đặt phòng" description={`Giữ lại phòng ${r.rooms.map((x) => x.number).join(', ') || '(danh sách chờ)'} cho ${r.nights} đêm như cũ. Phòng nào đã có khách khác đặt thì không khôi phục được; khi đó dùng Nhân bản.`} cta="Khôi phục" pending={pending} onSave={() => run(() => reinstate(r.id), 'Đã khôi phục đặt phòng')} />}
          {open === 'copy' && <CopyForm r={r} pending={pending} onSave={(ci, co) => start(async () => { setErr(''); const x = await copyReservation(r.id, ci, co); if (x.error) return setErr(x.error); setOpen(null); if (x.data) router.push(`/reservations/${x.data.id}?created=1`); })} />}
          {open === 'extraBed' && <ExtraBedForm r={r} pending={pending} onSave={(body) => run(() => setExtraBed(r.id, body), 'Đã lưu giường phụ')} />}
          {open === 'share' && <ShareForm r={r} pending={pending} onSave={(body) => run(() => addSharer(r.id, body), 'Đã thêm khách ở chung')} />}
          {open === 'noShow' && <FeeForm id={r.id} kind="NO_SHOW" title="Khách không đến" description="Đánh dấu không đến và nhả toàn bộ đêm phòng. Phí không đến ghi vào folio của đặt phòng." label="Ghi chú" min={0} cta="Xác nhận không đến" pending={pending} onSave={(reason, fee) => run(() => noShow(r.id, reason || undefined, fee), 'Đã đánh dấu không đến')} />}
          {open === 'checkOut' && <CheckOutForm r={r} pending={pending} onOpenFolio={(fid) => { setOpen(null); window.dispatchEvent(new CustomEvent(OPEN_FOLIO, { detail: fid })); setTimeout(() => document.getElementById(`folio-${fid}`)?.scrollIntoView({ block: 'start' }), 150); }} openIncidents={openIncidents} onCharge={(body) => start(async () => { setErr(''); const x = await chargeRoomNights(r.id, body); if (x.error) return setErr(x.error); router.refresh(); })} onSave={async (payments, ack, waive) => { if (await ask({ action: 'fo.checkout', subject: `${r.code} · ${r.guest.fullName}`, ...(waive ? { details: [`Miễn tiền phòng: ${waive}`] } : {}) })) run(() => checkOut(r.id, payments, ack, waive), 'Đã trả phòng'); }} />}
          {open === 'undoCheckOut' && <ReasonForm title="Huỷ trả phòng" description="Chỉ quản lý, trong cùng ngày kinh doanh và khi chưa xuất hoá đơn điện tử. Khách trở lại trạng thái đang ở, folio mở lại, giữ lại các đêm còn lại. Lý do ghi vào nhật ký kiểm soát." label="Lý do (bắt buộc, ít nhất 5 ký tự)" min={5} cta="Huỷ trả phòng" pending={pending} onSave={(reason) => run(() => undoCheckOut(r.id, reason), 'Đã huỷ trả phòng')} />}
          {open === 'adjust' && <ReasonForm title="Mở folio điều chỉnh sau trả phòng" description="Ghi phần chênh (thu thiếu, thu thừa, dịch vụ bỏ sót) mà không mở lại folio đã chốt. Ghi vào sổ ở kiểm toán đêm hôm nay, không xuất hoá đơn điện tử mới." label="Lý do điều chỉnh" min={10} cta="Mở folio điều chỉnh" pending={pending} onSave={(reason) => run(() => openAdjustmentFolio(r.id, reason), 'Đã mở folio điều chỉnh')} />}
          {open === 'folio' && <ReasonForm title="Mở thêm folio" description="Dùng để tách chi phí, ví dụ folio công ty và folio cá nhân." label="Tên folio" min={2} cta="Mở folio" safe pending={pending} onSave={(label) => run(() => addFolio(r.id, label), 'Đã mở folio mới')} />}
          {open === 'option' && <OptionForm r={r} pending={pending} onSave={(until, reason) => run(() => setTentativeOption(r.id, until, reason), 'Đã đổi hạn giữ chỗ')} />}
          {open === 'walk' && <WalkForm id={r.id} pending={pending} onSave={async (body) => { const ok = await ask({ action: 'fo.walk', subject: `${r.code} · ${r.guest.fullName}`, details: [`Nơi nhận: ${body.destination}`, `Đền bù: ${vnd(body.compensation || '0')} (khách sạn chịu)`] }); if (ok) run(() => walkReservation(r.id, { ...body, reason: ok.reason || body.reason }), 'Đã chuyển khách'); }} />}
          {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EditForm({ r, sources, segments, pending, onSave }: { r: ReservationOverview; sources: string[]; segments: string[]; pending: boolean; onSave: (b: Record<string, unknown>) => void }) {
  const [g, setG] = useState({ fullName: r.guest.fullName, phone: r.guest.phone ?? '', email: r.guest.email ?? '', nationality: r.guest.nationality ?? '' });
  const [f, setF] = useState({ adults: r.adults, children: r.children, channel: r.channel, segment: r.segment ?? '', agentRef: r.agentRef ?? '', specialRequest: r.specialRequest ?? '', note: r.note ?? '' });
  const ar = r.arrival;
  const [t, setT] = useState({ eta: ar.eta ?? '', etd: ar.etd ?? '', arrivalFlight: ar.arrivalFlight ?? '', departureFlight: ar.departureFlight ?? '', pickup: ar.pickup, dropoff: ar.dropoff, earlyCheckIn: !!ar.earlyCheckIn });
  const save = () => {
    const guest: Record<string, string> = {};
    if (g.fullName.trim() !== r.guest.fullName) guest.fullName = g.fullName.trim();
    for (const k of ['phone', 'email', 'nationality'] as const) if (g[k].trim() && g[k].trim() !== (r.guest[k] ?? '')) guest[k] = g[k].trim();
    const body: Record<string, unknown> = {};
    if (Object.keys(guest).length) body.guest = guest;
    if (f.adults !== r.adults) body.adults = f.adults;
    if (f.children !== r.children) body.children = f.children;
    for (const k of ['channel', 'segment', 'agentRef', 'specialRequest', 'note'] as const) if (f[k] !== ((r as unknown as Record<string, string | null>)[k] ?? '')) body[k] = f[k];
    for (const k of ['eta', 'etd', 'arrivalFlight', 'departureFlight'] as const) if (t[k] && t[k] !== (ar[k] ?? '')) body[k] = t[k].trim();
    for (const k of ['pickup', 'dropoff'] as const) if (t[k] !== ar[k]) body[k] = t[k];
    if (t.earlyCheckIn !== !!ar.earlyCheckIn) body.earlyCheckIn = t.earlyCheckIn;
    onSave(body);
  };
  return (
    <>
      <DialogHeader><DialogTitle>Sửa thông tin</DialogTitle><DialogDescription>Đổi phòng và đổi ngày dùng nút riêng.</DialogDescription></DialogHeader>
      <div className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2">
        <label className="sm:col-span-2">Họ tên<input className={ui.input} value={g.fullName} onChange={(e) => setG({ ...g, fullName: e.target.value })} /></label>
        <label>Điện thoại<input className={ui.input} value={g.phone} onChange={(e) => setG({ ...g, phone: e.target.value })} /></label>
        <label>Email<input className={ui.input} type="email" value={g.email} onChange={(e) => setG({ ...g, email: e.target.value })} /></label>
        <label>Quốc tịch<input className={ui.input} value={g.nationality} onChange={(e) => setG({ ...g, nationality: e.target.value.toUpperCase() })} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label>Người lớn<NumInput className={ui.input} type="number" min={1} max={20} value={f.adults} onChange={(e) => setF({ ...f, adults: Math.max(1, +e.target.value || 1) })} /></label>
          <label>Trẻ em<NumInput className={ui.input} type="number" min={0} max={20} value={f.children} onChange={(e) => setF({ ...f, children: Math.max(0, +e.target.value || 0) })} /></label>
        </div>
        <label>Nguồn<select className={ui.input} value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{[...new Set([f.channel, ...sources])].map((s) => <option key={s} value={s}>{codeLabel(s)}</option>)}</select></label>
        <label>Phân khúc<select className={ui.input} value={f.segment} onChange={(e) => setF({ ...f, segment: e.target.value })}><option value="">Chưa chọn</option>{[...new Set([...(f.segment ? [f.segment] : []), ...segments])].map((s) => <option key={s} value={s}>{codeLabel(s)}</option>)}</select></label>
        <label className="sm:col-span-2">Mã đặt của đối tác / OTA<input className={ui.input} value={f.agentRef} onChange={(e) => setF({ ...f, agentRef: e.target.value })} /></label>
        <label>Giờ đến<TimeInput className={ui.input} value={t.eta} onChange={(e) => setT({ ...t, eta: e.target.value })} /></label>
        <label>Chuyến bay đến<input className={ui.input} placeholder="VN1233" value={t.arrivalFlight} onChange={(e) => setT({ ...t, arrivalFlight: e.target.value.toUpperCase() })} /></label>
        <label>Giờ đi<TimeInput className={ui.input} value={t.etd} onChange={(e) => setT({ ...t, etd: e.target.value })} /></label>
        <label>Chuyến bay đi<input className={ui.input} value={t.departureFlight} onChange={(e) => setT({ ...t, departureFlight: e.target.value.toUpperCase() })} /></label>
        <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" className="size-5" checked={t.pickup} onChange={(e) => setT({ ...t, pickup: e.target.checked })} />Đón sân bay</label>
        <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" className="size-5" checked={t.dropoff} onChange={(e) => setT({ ...t, dropoff: e.target.checked })} />Tiễn sân bay</label>
        <label className="flex items-center gap-2 text-sm text-foreground sm:col-span-2"><input type="checkbox" className="size-5" checked={t.earlyCheckIn} onChange={(e) => setT({ ...t, earlyCheckIn: e.target.checked })} />Khách xin nhận phòng sớm (buồng phòng dọn trước)</label>
        <label className="sm:col-span-2">Yêu cầu đặc biệt<input className={ui.input} value={f.specialRequest} onChange={(e) => setF({ ...f, specialRequest: e.target.value })} /></label>
        <label className="sm:col-span-2">Ghi chú nội bộ<textarea className={cn(ui.input, 'h-20 py-2')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[g.fullName.trim().length < 2 && 'họ tên (ít nhất 2 ký tự)']} onClick={save}>Lưu</GuardButton></DialogFooter>
    </>
  );
}

function MoveForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (b: { reservationRoomId: string; roomId: string; ratePerNight?: string; reason?: string; dirtyReason?: string }) => void }) {
  const bd = r.property.businessDate;
  const can = useCan();
  const inHouse = r.status === 'CHECKED_IN';
  const [dirtyReason, setDirtyReason] = useState('');
  const from = r.status === 'CHECKED_IN' && bd > r.checkIn ? bd : r.checkIn;
  const [rr, setRr] = useState(r.rooms[0]?.id ?? '');
  const [avail, setAvail] = useState<Availability | null>(null);
  const [roomId, setRoomId] = useState('');
  const [rate, setRate] = useState('');
  const [reason, setReason] = useState('');
  const [loading, start] = useTransition();
  const [err, setErr] = useState('');
  const load = () =>
    start(async () => {
      const x = await availability(r.property.id, from, r.checkOut);
      if (x.error) setErr(x.error);
      else setAvail(x.data ?? null);
    });
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = avail?.roomTypes.flatMap((t) => t.rooms).find((x) => x.id === roomId);
  const dirtyPick = inHouse && !!picked && picked.hkStatus !== 'CLEAN' && picked.hkStatus !== 'INSPECTED';
  return (
    <>
      <DialogHeader>
        <DialogTitle>Đổi phòng</DialogTitle>
        <DialogDescription>{r.status === 'CHECKED_IN' ? `Chuyển các đêm từ ${from.split('-').reverse().join('/')}; đêm đã ở giữ phòng cũ, phòng cũ chuyển sang bẩn.` : 'Chuyển toàn bộ đêm sang phòng mới.'}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3 text-xs text-muted-foreground">
        {r.rooms.length > 1 && <label>Phòng hiện tại<select className={ui.input} value={rr} onChange={(e) => setRr(e.target.value)}>{r.rooms.map((x) => <option key={x.id} value={x.id}>{x.number} · {x.type.name}</option>)}</select></label>}
        {err && <p className="text-destructive">{err}</p>}
        {loading && <p>Đang tìm phòng trống…</p>}
        {avail && (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {avail.roomTypes.filter((t) => t.rooms.length).map((t) => (
              <div key={t.id}>
                <div className="mb-1 font-medium text-foreground">{t.name}</div>
                <div className="flex flex-wrap gap-2">
                  {t.rooms.map((x) => {
                    // khách đang ở vào phòng mới ngay: chỉ phòng sạch, phòng hỏng / tạm ngưng không chọn được
                    const notReady = inHouse && x.hkStatus !== 'CLEAN' && x.hkStatus !== 'INSPECTED';
                    const blocked = notReady && (x.hkStatus === 'OUT_OF_ORDER' || x.hkStatus === 'OUT_OF_SERVICE');
                    return (
                      <button key={x.id} type="button" disabled={blocked} aria-pressed={roomId === x.id} title={notReady ? HK_LABEL[x.hkStatus] ?? x.hkStatus : undefined} onClick={() => setRoomId(x.id)} className={cn('h-11 min-w-14 rounded-lg border px-2 text-sm tabular-nums disabled:opacity-40', roomId === x.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground hover:bg-muted', notReady && roomId !== x.id && 'border-dashed text-muted-foreground')}>
                        {x.number}{notReady && <span className="block text-2xs leading-none">{HK_LABEL[x.hkStatus] ?? x.hkStatus}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {avail.roomTypes.every((t) => !t.rooms.length) && <p>Không còn phòng trống suốt các đêm này.</p>}
          </div>
        )}
        <label>Giá mới mỗi đêm (bỏ trống = giữ giá cũ)<input inputMode="numeric" className={ui.input} value={groupDigits(rate)} onChange={(e) => setRate(e.target.value.replace(/\D/g, ''))} /></label>
        <label>Lý do<input className={ui.input} placeholder="Khách đổi ý, phòng hỏng điều hoà…" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        {dirtyPick && (can('FO.CHECKIN.DIRTY') ? (
          <label className="text-warning">Phòng chưa sạch: lý do vẫn cho khách vào (quản lý ca)<input className={ui.input} placeholder="Khách VIP cần phòng ngay, buồng phòng đang dọn…" value={dirtyReason} onChange={(e) => setDirtyReason(e.target.value)} /></label>
        ) : (
          <p className="text-warning">Phòng này chưa sạch. Khách đang ở chỉ được chuyển vào phòng sạch: chọn phòng khác hoặc nhờ quản lý ca.</p>
        ))}
      </div>
      <DialogFooter><GuardButton className={ui.primary} disabled={pending || !rr || (dirtyPick && (!can('FO.CHECKIN.DIRTY') || dirtyReason.trim().length < 5))} missing={[!roomId && 'phòng']} onClick={() => onSave({ reservationRoomId: rr, roomId, ratePerNight: rate || undefined, reason: reason || undefined, dirtyReason: dirtyPick ? dirtyReason.trim() : undefined })}>Đổi phòng</GuardButton></DialogFooter>
    </>
  );
}

function DatesForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (ci: string, co: string) => void }) {
  const inHouse = r.status === 'CHECKED_IN';
  const [ci, setCi] = useState(r.checkIn);
  const [co, setCo] = useState(r.checkOut);
  const bd = r.property.businessDate;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{inHouse ? 'Gia hạn hoặc trả sớm' : 'Đổi ngày'}</DialogTitle>
        <DialogDescription>Giữ nguyên phòng. Nếu phòng không còn trống thêm đêm, hệ thống báo lỗi và không đổi gì; khi đó đổi phòng trước.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
        <label>Ngày đến<DateInput className={ui.input} value={ci} min={bd} disabled={inHouse} onChange={(e) => { setCi(e.target.value); if (co <= e.target.value) setCo(addDays(e.target.value, 1)); }} /></label>
        <label>Ngày đi<DateInput className={ui.input} value={co} min={inHouse ? (bd > ci ? bd : addDays(ci, 1)) : addDays(ci, 1)} onChange={(e) => setCo(e.target.value)} /></label>
      </div>
      <DialogFooter><GuardButton className={ui.primary} disabled={pending || (ci === r.checkIn && co === r.checkOut)} blocked={(co <= ci && 'Ngày đi phải sau ngày đến.')} onClick={() => onSave(ci, co)}>Lưu ngày mới</GuardButton></DialogFooter>
    </>
  );
}

function RateForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (rr: string, rate: string) => void }) {
  const [rr, setRr] = useState(r.rooms[0]?.id ?? '');
  const cur = r.rooms.find((x) => x.id === rr);
  const [rate, setRate] = useState(cur?.ratePerNight ?? '');
  return (
    <>
      <DialogHeader><DialogTitle>Đổi giá mỗi đêm</DialogTitle><DialogDescription>Áp dụng cho các đêm kiểm toán đêm chưa ghi vào folio. Đêm đã ghi thì giảm trừ trên folio.</DialogDescription></DialogHeader>
      <div className="space-y-3 text-xs text-muted-foreground">
        {r.rooms.length > 1 && <label>Phòng<select className={ui.input} value={rr} onChange={(e) => { setRr(e.target.value); setRate(r.rooms.find((x) => x.id === e.target.value)?.ratePerNight ?? ''); }}>{r.rooms.map((x) => <option key={x.id} value={x.id}>{x.number}</option>)}</select></label>}
        <label>Giá mỗi đêm (VND, đã gồm phí và VAT)<input inputMode="numeric" className={ui.input} value={groupDigits(rate)} onChange={(e) => setRate(e.target.value.replace(/\D/g, ''))} /></label>
      </div>
      <DialogFooter><GuardButton className={ui.primary} disabled={pending || rate === cur?.ratePerNight} missing={[!rate && 'giá']} onClick={() => onSave(rr, rate)}>Lưu giá</GuardButton></DialogFooter>
    </>
  );
}

/** Huỷ / không đến kèm phí theo chính sách mã giá; sửa số tiền thấp hơn chính sách cần quyền quản lý */
function FeeForm({ id, kind, title, description, label, min, cta, pending, onSave }: { id: string; kind: 'CANCEL' | 'NO_SHOW'; title: string; description: string; label: string; min: number; cta: string; pending: boolean; onSave: (reason: string, fee: string) => void }) {
  const [v, setV] = useState('');
  const [q, setQ] = useState<FeeQuote | null>(null);
  const [fee, setFee] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    cancelFee(id, kind).then((r) => {
      if (r.error || !r.data) return setErr(r.error ?? 'Không tính được phí');
      setQ(r.data);
      setFee(r.data.amount);
    });
  }, [id, kind]);
  const lower = q && fee !== '' && BigInt(fee) < BigInt(q.amount);
  return (
    <>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <div className="space-y-3 text-sm">
        <div className="rounded-md border bg-muted/40 p-3">
          {q ? (
            <>
              <p>{q.policy}</p>
              <p className="mt-1 font-medium tabular-nums">Phí theo chính sách: {vnd(q.amount)}</p>
            </>
          ) : <p className="text-muted-foreground">{err || 'Đang tính phí…'}</p>}
        </div>
        <label className="block text-xs text-muted-foreground">Phí thu (VND, không chịu VAT)<input inputMode="numeric" className={ui.input} value={groupDigits(fee)} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} /></label>
        {lower && <p className="text-xs text-warning">Thu thấp hơn chính sách cần quyền quản lý (miễn hoặc giảm phí).</p>}
        <label className="block text-xs text-muted-foreground">{label}<input className={ui.input} value={v} onChange={(e) => setV(e.target.value)} /></label>
      </div>
      <DialogFooter><button className={ui.danger} disabled={pending || v.trim().length < min || fee === ''} onClick={() => onSave(v.trim(), fee)}>{cta}</button></DialogFooter>
    </>
  );
}

/** Đổi hạn giữ chỗ của đặt phòng chờ xác nhận (giờ Việt Nam), không muộn hơn 23:59 ngày đến */
function OptionForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (optionUntil: string, reason?: string) => void }) {
  const [v, setV] = useState(() => toVnInput(r.tentative?.optionUntil ?? new Date()));
  const [reason, setReason] = useState(r.tentative?.reason ?? '');
  const max = toVnInput(latestOption(r.checkIn));
  const ok = v.length === 16 && v <= max && Date.parse(fromVnInput(v)) > Date.now() + 60_000;
  return (
    <>
      <DialogHeader><DialogTitle>Đổi hạn giữ chỗ</DialogTitle><DialogDescription>Phòng vẫn được giữ. Quá hạn mà chưa xác nhận hoặc chưa nhận cọc thì đặt phòng báo đỏ để lễ tân xử lý (không tự huỷ).</DialogDescription></DialogHeader>
      <label className="text-xs text-muted-foreground">Giữ đến (giờ Việt Nam)<DateTimeInput aria-label="Giữ chỗ đến" className={ui.input} value={v} max={max} onChange={setV} /></label>
      <label className="text-xs text-muted-foreground">Lý do chờ<input className={ui.input} list="tentative-reasons" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
      <datalist id="tentative-reasons">{TENTATIVE_REASONS.map((x) => <option key={x} value={x} />)}</datalist>
      {!ok && <p className="text-xs text-destructive">Hạn giữ phải sau bây giờ và không muộn hơn 23:59 ngày đến.</p>}
      <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={() => onSave(fromVnInput(v), reason.trim() || undefined)}>Lưu hạn giữ chỗ</GuardButton></DialogFooter>
    </>
  );
}

function ReasonForm({ title, description, label, min, cta, pending, onSave, safe }: { title: string; description: string; label: string; min: number; cta: string; pending: boolean; onSave: (reason: string) => void; safe?: boolean }) {
  const [v, setV] = useState('');
  return (
    <>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <label className="text-xs text-muted-foreground">{label}<input className={ui.input} value={v} onChange={(e) => setV(e.target.value)} /></label>
      <DialogFooter><button className={safe ? ui.primary : ui.danger} disabled={pending || v.trim().length < min} onClick={() => onSave(v.trim())}>{cta}</button></DialogFooter>
    </>
  );
}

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
function CheckOutForm({ r, pending, onSave, onCharge, onOpenFolio, openIncidents = 0 }: { onOpenFolio: (folioId: string) => void; r: ReservationOverview; pending: boolean; openIncidents?: number; onCharge: (b: { mode: 'FULL' | 'PARTIAL'; amount?: string; reason?: string }) => void; onSave: (p: { folioId: string; method: string; amount: string; reference?: string }[], ackOpenIncidents: boolean, waiveReason?: string) => void }) {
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
      <DialogFooter><GuardButton className={ui.primary} disabled={pending || !nightsOk || (openIncidents > 0 && !ack)} missing={[!ok]} onClick={() => onSave(rows.map(({ reference, ...x }) => (reference ? { ...x, reference } : x)), openIncidents > 0 && ack, nights.length > 0 ? reason.trim() : undefined)}>{rows.length ? 'Thu tiền và trả phòng' : 'Trả phòng'}</GuardButton></DialogFooter>
    </>
  );
}

function ConfirmForm({ title, description, cta, pending, onSave }: { title: string; description: string; cta: string; pending: boolean; onSave: () => void }) {
  return (
    <>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <DialogFooter><button className={ui.primary} disabled={pending} onClick={onSave}>{cta}</button></DialogFooter>
    </>
  );
}

function CopyForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (ci: string, co: string) => void }) {
  const bd = r.property.businessDate;
  const start0 = r.checkIn >= bd ? addDays(r.checkOut, 0) : bd;
  const [ci, setCi] = useState(start0);
  const [co, setCo] = useState(addDays(start0, r.nights || 1));
  return (
    <>
      <DialogHeader>
        <DialogTitle>Nhân bản đặt phòng</DialogTitle>
        <DialogDescription>Tạo đặt phòng mới cùng khách, cùng hạng phòng, giá, giường phụ, nguồn và phân khúc. Ưu tiên đúng phòng cũ nếu còn trống. Hợp đồng đại lý không được chép.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
        <label>Ngày đến<DateInput className={ui.input} value={ci} min={bd} onChange={(e) => { setCi(e.target.value); if (co <= e.target.value) setCo(addDays(e.target.value, 1)); }} /></label>
        <label>Ngày đi<DateInput className={ui.input} value={co} min={addDays(ci, 1)} onChange={(e) => setCo(e.target.value)} /></label>
      </div>
      <DialogFooter><GuardButton className={ui.primary} disabled={pending || ci < bd} blocked={(co <= ci && 'Ngày đi phải sau ngày đến.')} onClick={() => onSave(ci, co)}>Tạo bản sao</GuardButton></DialogFooter>
    </>
  );
}

function ExtraBedForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (b: { reservationRoomId: string; extraBeds: number; extraBedRate?: string }) => void }) {
  const [rr, setRr] = useState(r.rooms[0]?.id ?? '');
  const cur = r.rooms.find((x) => x.id === rr);
  const [beds, setBeds] = useState(cur?.extraBeds ?? 0);
  const [rate, setRate] = useState(cur && cur.extraBedRate !== '0' ? cur.extraBedRate : '');
  const pick = (id: string) => {
    const x = r.rooms.find((y) => y.id === id);
    setRr(id);
    setBeds(x?.extraBeds ?? 0);
    setRate(x && x.extraBedRate !== '0' ? x.extraBedRate : '');
  };
  return (
    <>
      <DialogHeader><DialogTitle>Giường phụ</DialogTitle><DialogDescription>Phụ thu ghi vào folio mỗi đêm khi chạy kiểm toán đêm. Bỏ trống phụ thu = mức của hạng phòng.</DialogDescription></DialogHeader>
      <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
        {r.rooms.length > 1 && <label className="col-span-2">Phòng<select className={ui.input} value={rr} onChange={(e) => pick(e.target.value)}>{r.rooms.map((x) => <option key={x.id} value={x.id}>{x.number} · {x.type.name}</option>)}</select></label>}
        <label>Số giường phụ<NumInput type="number" min={0} max={4} className={ui.input} value={beds} onChange={(e) => setBeds(Math.min(4, Math.max(0, +e.target.value || 0)))} /></label>
        <label>Phụ thu mỗi giường/đêm (VND)<input inputMode="numeric" className={ui.input} value={groupDigits(rate)} disabled={!beds} onChange={(e) => setRate(e.target.value.replace(/\D/g, ''))} /></label>
      </div>
      <DialogFooter><button className={ui.primary} disabled={pending || !rr} onClick={() => onSave({ reservationRoomId: rr, extraBeds: beds, extraBedRate: beds && rate ? rate : undefined })}>Lưu</button></DialogFooter>
    </>
  );
}

function ShareForm({ r, pending, onSave }: { r: ReservationOverview; pending: boolean; onSave: (b: { fullName: string; nationality?: string; roomId?: string; ownFolio: boolean }) => void }) {
  const [name, setName] = useState('');
  const [nat, setNat] = useState('VN');
  const [roomId, setRoomId] = useState(r.rooms[0]?.roomId ?? '');
  const [own, setOwn] = useState(true);
  return (
    <>
      <DialogHeader><DialogTitle>Thêm khách ở chung phòng</DialogTitle><DialogDescription>Khách ở chung được tính vào khai báo lưu trú. Folio riêng để khách tự thanh toán phần của mình; khi khách trả phòng trước thì tách ra.</DialogDescription></DialogHeader>
      <div className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2">
        <label className="sm:col-span-2">Họ tên<input className={ui.input} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Quốc tịch (mã 2 chữ)<input className={ui.input} maxLength={2} value={nat} onChange={(e) => setNat(e.target.value.toUpperCase())} /></label>
        {r.rooms.length > 1 && <label>Phòng<select className={ui.input} value={roomId} onChange={(e) => setRoomId(e.target.value)}>{r.rooms.map((x) => <option key={x.id} value={x.roomId}>{x.number}</option>)}</select></label>}
        <label className="flex items-center gap-2 text-sm text-foreground sm:col-span-2"><input type="checkbox" className="size-5" checked={own} onChange={(e) => setOwn(e.target.checked)} />Mở folio riêng cho khách này</label>
      </div>
      <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[name.trim().length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => onSave({ fullName: name.trim(), nationality: nat || undefined, roomId: roomId || undefined, ownFolio: own })}>Thêm khách</GuardButton></DialogFooter>
    </>
  );
}

/** Chuyển khách (walk) khi hết phòng thật: ghi nơi nhận và chi phí đền bù; đặt phòng được huỷ không thu phí. */
function WalkForm({ id, pending, onSave }: { id: string; pending: boolean; onSave: (b: { destinationPropertyId?: string; destination: string; reason: string; compensation?: string; skipReason?: string }) => void }) {
  const [f, setF] = useState({ dest: '', destination: '', reason: '', compensation: '', skipReason: '' });
  const [plan, setPlan] = useState<WalkOptions | null>(null);
  useEffect(() => {
    let live = true;
    void walkOptions(id).then((r) => {
      if (!live || !r.data) return;
      setPlan(r.data);
      const first = r.data.options.find((o) => o.enough);
      if (first) setF((x) => ({ ...x, dest: first.propertyId, destination: first.name }));
    });
    return () => { live = false; };
  }, [id]);
  // Phase 118: bỏ qua cơ sở xếp trên còn đủ phòng (hoặc chuyển ra khách sạn ngoài khi cơ sở chị em còn phòng) phải ghi lý do
  const opts = plan?.options ?? [];
  const destRank = f.dest ? opts.find((o) => o.propertyId === f.dest)?.rank ?? Infinity : Infinity;
  const skipped = opts.filter((o) => o.rank < destRank && o.enough);
  const ok = f.destination.trim().length >= 2 && f.reason.trim().length >= 3 && /^\d*$/.test(f.compensation) && (!skipped.length || f.skipReason.trim().length >= 10);
  return (
    <>
      <DialogHeader><DialogTitle>Chuyển khách</DialogTitle><DialogDescription>Dùng khi hết phòng thật cho đặt phòng bán vượt. Đặt phòng được huỷ không thu phí; chi phí đền bù (taxi, chênh lệch giá) do khách sạn chịu và vào báo cáo bán vượt.</DialogDescription></DialogHeader>
      {opts.length > 0 && (
        <div className="space-y-1 text-sm">
          <p className="text-xs text-muted-foreground">Thứ tự nhận khách của cụm {plan?.cluster} (cần {plan?.rooms} phòng)</p>
          {opts.map((o) => (
            <label key={o.propertyId} className="flex items-center gap-2">
              <input type="radio" name="walk-dest" checked={f.dest === o.propertyId} onChange={() => setF({ ...f, dest: o.propertyId, destination: o.name })} />
              <span>{o.rank}. {o.name}</span>
              <span className={o.enough ? 'text-success' : 'text-muted-foreground'}>{o.available} phòng trống</span>
              {o.note && <span className="text-xs text-muted-foreground">· {o.note}</span>}
            </label>
          ))}
          <label className="flex items-center gap-2"><input type="radio" name="walk-dest" checked={!f.dest} onChange={() => setF({ ...f, dest: '', destination: '' })} /><span>Khách sạn ngoài chuỗi</span></label>
        </div>
      )}
      <label className="text-xs text-muted-foreground">Nơi nhận khách {f.dest ? '(ghi thêm hạng phòng)' : '(tên khách sạn khác)'}<input className={ui.input} value={f.destination} onChange={(e) => setF({ ...f, destination: e.target.value })} placeholder="Ví dụ: Le Boutique, phòng Deluxe" /></label>
      <label className="text-xs text-muted-foreground">Lý do<input className={ui.input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Ví dụ: khách ở thêm, hết phòng hạng này" /></label>
      {skipped.length > 0 && (
        <label className="text-xs text-muted-foreground">Lý do bỏ qua {skipped.map((o) => o.name).join(', ')} (còn phòng, xếp trước)<input className={ui.input} value={f.skipReason} onChange={(e) => setF({ ...f, skipReason: e.target.value })} placeholder="Ít nhất 10 ký tự, vd khách muốn gần bến tàu" /></label>
      )}
      <label className="text-xs text-muted-foreground">Chi phí đền bù (VND, nếu có)<input className={ui.input} inputMode="numeric" value={f.compensation} onChange={(e) => setF({ ...f, compensation: e.target.value.replace(/\D/g, '') })} /></label>
      <DialogFooter><GuardButton className={ui.danger} disabled={pending} missing={[!ok]} onClick={() => onSave({ ...(f.dest ? { destinationPropertyId: f.dest } : {}), destination: f.destination.trim(), reason: f.reason.trim(), compensation: f.compensation || undefined, ...(skipped.length ? { skipReason: f.skipReason.trim() } : {}) })}>Chuyển khách</GuardButton></DialogFooter>
    </>
  );
}
