'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { propertyShort } from '@/components/pms/property';
import { NumInput } from '@/components/ui/num-input';
import { NeedApproval, useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, ReceiptText } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useEffect, useState, useTransition } from 'react';
import { vnd, type FnbCheck, type FnbClosedCheck, type FnbMenuItem, type FnbOpenCheck, type FnbTable, type InHouseGuest } from '@/lib/api';
import { BillActions } from './bill-client';
import { cn } from '@/lib/utils';
import { addItems, fireCourse, openCheck, payCashAndClose, reopenCheck, sendKitchen, setDiscount, settleCheck, vietQr, voidItem, cancelCheck, voidCheck } from './actions';
import { ui } from '@/lib/ui';
import { COURSE_SHORT, COURSES } from './labels';

const primary = ui.primary;
const ghost = ui.ghost;
const input = ui.input;

function Err({ msg }: { msg?: string }) {
  return msg ? <p className="text-sm text-destructive">{msg}</p> : null;
}

export function TableButton({ propertyId, outletId, table }: { propertyId: string; outletId: string; table: FnbTable }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  return (
    <button
      disabled={pending}
      onClick={() => start(async () => {
        const r = await openCheck(propertyId, outletId, { tableId: table.id, covers: Math.min(2, table.seats) });
        if (r?.error) setErr(r.error);
      })}
      aria-label={`Mở order bàn ${table.name}, ${table.seats} chỗ`}
      className={cn('flex h-full min-h-[6.5rem] w-full flex-col justify-between rounded-xl border border-dashed border-input bg-card p-3 text-left transition-colors hover:border-primary sm:min-h-36 sm:p-4', err && 'border-destructive/50')}
    >
      <span className="text-xl font-semibold sm:text-2xl">{table.name}</span>
      <span className={cn('text-xs', err ? 'text-destructive' : 'text-muted-foreground')}>{pending ? 'Đang mở…' : err || `Trống, ${table.seats} chỗ`}</span>
    </button>
  );
}

const seatedText = (at: string) => {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 60_000));
  if (m < 60) return `${m} phút`;
  if (m >= 1440) return `${Math.floor(m / 1440)} ngày`;
  return m % 60 ? `${Math.floor(m / 60)} giờ ${m % 60} phút` : `${m / 60} giờ`;
};
/** Thời gian ngồi, tự cập nhật mỗi phút */
export function Seated({ at, className, prefix = '' }: { at: string; className?: string; prefix?: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return <span className={className} suppressHydrationWarning>{prefix}{seatedText(at)}</span>;
}

/** Đơn mang đi, không gắn bàn: phục vụ phòng, mang đi, hoặc khách lưu trú gọi tại quầy */
export function WalkInButton({ propertyId, outletId, inHouse, roomService, compact }: { propertyId: string; outletId: string; inHouse: InHouseGuest[]; roomService: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [reservationId, setReservationId] = useState('');
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const name = roomService ? 'Order phục vụ phòng' : 'Đơn mang đi';
  return (
    <>
      <button className={compact ? ghost : primary} onClick={() => { setErr(''); setOpen(true); }}><Plus className="size-4" aria-hidden />{compact ? (roomService ? 'Order' : 'Mang đi') : name}</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{name}</DialogTitle><DialogDescription>{roomService ? 'Chọn khách đang ở để ghi món vào phòng.' : 'Order không gắn bàn. Khách đang ở thì chọn phòng để ghi vào phòng khi tính tiền.'}</DialogDescription></DialogHeader>
          <label className="block text-xs text-muted-foreground">Khách
            <select className={input} value={reservationId} onChange={(e) => setReservationId(e.target.value)}>
              <option value="">Khách vãng lai</option>
              {inHouse.map((g) => <option key={g.reservationId} value={g.reservationId}>{propertyShort(g.propertyId)} · {g.rooms.join(', ')} · {g.guestName}{g.noPost ? ' · thu ngay (No-Post)' : ''}</option>)}
            </select>
          </label>
          <Err msg={err} />
          <DialogFooter>
            <button disabled={pending} className={primary} onClick={() => start(async () => {
              setErr('');
              const r = await openCheck(propertyId, outletId, reservationId ? { reservationId } : { guestName: 'Khách vãng lai' });
              if (r?.error) setErr(r.error);
            })}>Mở order</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Hoá đơn đã thanh toán 24 giờ qua: xem lại, in lại, quản lý mở lại */
export function ClosedChecks({ base, checks, full }: { base: string; checks: FnbClosedCheck[]; full?: boolean }) {
  return (
    <Sheet>
      <SheetTrigger asChild><button className={cn(ghost, full && 'w-full')}><ReceiptText className="size-4" aria-hidden />Hoá đơn 24 giờ qua{checks.length > 0 && ` (${checks.length})`}</button></SheetTrigger>
      <SheetContent>
        <SheetHeader><SheetTitle>Hoá đơn 24 giờ qua</SheetTitle><SheetDescription>{checks.length ? 'Bấm một hoá đơn để xem món; quản lý có thể mở lại.' : 'Chưa có hoá đơn nào thanh toán trong 24 giờ qua.'}</SheetDescription></SheetHeader>
        <ul className="divide-y text-sm">
          {checks.map((c) => (
            <li key={c.id}>
              <SheetClose asChild>
                <Link href={`${base}&check=${c.id}`} className="flex min-h-14 items-center justify-between gap-3 rounded-md px-2 py-2 hover:bg-muted">
                  <span className="min-w-0"><span className="block truncate font-medium">{c.table ? `Bàn ${c.table}` : c.guestName ?? c.number}</span><span className="block text-xs text-muted-foreground">{new Date(c.settledAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}{c.settlement === 'ROOM' ? ', ghi vào phòng' : ''}, {c.number}</span></span>
                  <span className="shrink-0 font-medium tabular-nums">{vnd(c.total)} ₫</span>
                </Link>
              </SheetClose>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

type Cart = Record<string, { qty: number; note: string }>;
/** Món đã chọn nhưng chưa thêm vào bill, giữ riêng theo từng bill: đổi bàn không lẫn món, quay lại vẫn còn */
const drafts = new Map<string, Cart>();

/** Thực đơn dạng nút bấm: chạm để thêm vào giỏ, gửi một lần */
export function MenuPad({ checkId, menu }: { checkId: string; menu: FnbMenuItem[] }) {
  const cats = [...new Set(menu.map((m) => m.category))];
  const [cat, setCat] = useState(cats[0] ?? '');
  const [cart, setCartState] = useState<Cart>({});
  useEffect(() => setCartState(drafts.get(checkId) ?? {}), [checkId]);
  const setCart = (next: Cart | ((c: Cart) => Cart)) => setCartState((c) => {
    const v = typeof next === 'function' ? next(c) : next;
    if (Object.values(v).some((x) => x.qty > 0)) drafts.set(checkId, v);
    else drafts.delete(checkId);
    return v;
  });
  const [course, setCourse] = useState(0);
  const [hold, setHold] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const lines = Object.entries(cart).filter(([id, v]) => v.qty > 0 && menu.some((m) => m.id === id));
  const total = lines.reduce((a, [id, v]) => a + Number(menu.find((m) => m.id === id)!.price) * v.qty, 0);
  const bump = (id: string, d: number) => setCart((c) => ({ ...c, [id]: { qty: Math.max(0, (c[id]?.qty ?? 0) + d), note: c[id]?.note ?? '' } }));

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Nhóm món" className={ui.chipRow}>
        {cats.map((c) => <button key={c} type="button" onClick={() => setCat(c)} aria-pressed={c === cat} className={ui.chip}>{c}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-2 md:gap-3 xl:grid-cols-3">
        {menu.filter((m) => m.category === cat).map((m) => (
          <button key={m.id} onClick={() => bump(m.id, 1)} className={cn('relative flex min-h-[5.5rem] flex-col justify-between rounded-xl border bg-card p-3.5 text-left transition-colors hover:border-primary active:scale-[0.98] motion-reduce:active:scale-100', cart[m.id]?.qty ? 'border-primary' : 'border-border')}>
            <div className="pr-8 text-sm font-semibold leading-tight">{m.name}</div>
            <div className="mt-1 text-xs text-muted-foreground">{vnd(m.price)} ₫{m.department === 'FB_ALCOHOL' ? ' · VAT 10%' : ''}</div>
            {cart[m.id]?.qty ? <span className="absolute right-2.5 top-2.5 grid size-6 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{cart[m.id].qty}</span> : null}
          </button>
        ))}
      </div>
      {lines.length === 0 && <p className="text-xs text-muted-foreground">Món chọn cho bàn nào giữ riêng ở bàn đó, đổi bàn không lẫn.</p>}
      {lines.length > 0 && (
        /* Giỏ món dính đáy màn hình trên điện thoại: nút "Thêm món" luôn trong tầm ngón cái. */
        <div className="sticky bottom-[calc(var(--lc-bottom-nav)+0.5rem+env(safe-area-inset-bottom))] z-20 max-h-[55vh] space-y-2 overflow-y-auto rounded-xl border border-primary/30 bg-card p-3 shadow-float lg:static lg:max-h-none lg:shadow-none">
          {lines.map(([id, v]) => {
            const m = menu.find((x) => x.id === id)!;
            return (
              <div key={id} className="flex items-center gap-2 text-sm">
                <button aria-label="Bớt một" className={cn(ghost, 'min-w-11 px-2 py-0.5 sm:min-w-8')} onClick={() => bump(id, -1)}>−</button>
                <span className="w-5 text-center tabular-nums">{v.qty}</span>
                <button aria-label="Thêm một" className={cn(ghost, 'min-w-11 px-2 py-0.5 sm:min-w-8')} onClick={() => bump(id, 1)}>+</button>
                <span className="flex-1 truncate">{m.name}</span>
                <input value={v.note} onChange={(e) => setCart((c) => ({ ...c, [id]: { ...c[id], note: e.target.value } }))} placeholder="Ghi chú" aria-label="Ghi chú" className={cn(input, 'w-24 sm:w-32 sm:text-xs')} />
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <select aria-label="Lượt phục vụ" className={cn(input, 'w-auto flex-1 sm:flex-none')} value={course} onChange={(e) => { const v = Number(e.target.value); setCourse(v); if (v === 0) setHold(false); }}>
              {COURSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {course > 0 && <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={hold} onChange={(e) => setHold(e.target.checked)} />Giữ, chờ gọi lượt</label>}
          </div>
          <div className="flex items-center gap-2">
            <button disabled={pending} className={cn(primary, 'flex-1')} onClick={() => start(async () => {
              setErr('');
              const r = await addItems(checkId, lines.map(([menuItemId, v]) => ({ menuItemId, quantity: v.qty, note: v.note || undefined, ...(course ? { course, hold } : {}) })));
              if (r.error) return setErr(r.error);
              setCart({});
            })}>Thêm {lines.reduce((a, [, v]) => a + v.qty, 0)} món · {vnd(total)} ₫</button>
            <button className={ghost} onClick={() => setCart({})}>Xoá</button>
          </div>
          <Err msg={err} />
        </div>
      )}
    </div>
  );
}

export function CheckPanel({ check, inHouse, folioOpen, backHref, others = [], tables = [], canReopen = false }: { check: FnbCheck; inHouse: InHouseGuest[]; folioOpen: boolean; backHref: string; others?: (FnbOpenCheck & { label?: string })[]; tables?: FnbTable[]; canReopen?: boolean }) {
  const router = useRouter();
  const ask = useConfirm();
  const allow = useCan();
  const canVoid = allow('POS.VOID'), canDiscount = allow('POS.DISCOUNT');
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const [voiding, setVoiding] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [disc, setDisc] = useState({ open: false, pct: check.discountBp / 100 || 20, note: check.discountNote ?? '' });
  const [roomRes, setRoomRes] = useState(check.reservationId ?? '');
  const [toRoom, setToRoom] = useState(false);
  const [reopen, setReopen] = useState<string | null>(null);
  const act = (fn: () => Promise<{ error?: string }>, after?: () => void) => start(async () => {
    setErr('');
    const r = await fn();
    if (r.error) setErr(r.error);
    else after?.();
  });
  const isOpen = check.status === 'OPEN';
  const pendingCount = check.items.filter((i) => !i.sentAt && !i.voidedAt && !i.held).length;
  const liveItems = check.items.filter((i) => !i.voidedAt);
  const sentLive = liveItems.filter((i) => i.sentAt).length;
  const cancelOrder = async () => {
    const where = check.table ? `Bàn ${check.table.name}` : check.guestName ?? 'Đơn mang đi / không gắn bàn';
    if (liveItems.length === 0) {
      if (!(await ask({ action: 'pos.check_cancel', subject: `${where} · ${check.number}`, details: ['Order chưa có món, bàn trống trở lại ngay.'], confirmLabel: 'Huỷ order', danger: true }))) return;
      act(() => cancelCheck(check.id), () => router.push(backHref));
      return;
    }
    const r = await ask({ action: 'pos.check_void', subject: `${where} · ${check.number}`, details: [`Huỷ ${liveItems.reduce((a, i) => a + i.quantity, 0)} món, tạm tính ${vnd(check.totals.subtotal)} ₫.`, ...(sentLive ? [`${sentLive} món đã báo bếp: chỉ quản lý huỷ được.`] : [])], confirmLabel: 'Huỷ order' });
    if (!r?.reason) return;
    act(() => voidCheck(check.id, r.reason!), () => router.push(backHref));
  };
  const heldCourses = [...new Set(check.items.filter((i) => i.held && !i.voidedAt && !i.sentAt).map((i) => i.course))].sort();

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">{check.table ? `Bàn ${check.table.name}` : check.guestName ?? 'Không bàn'}</h2>
          <p className="text-xs text-muted-foreground">{check.covers} khách{isOpen && <Seated at={check.openedAt} prefix=", ngồi " />}{check.inHouse ? `, ${propertyShort(check.inHouse.propertyId)} phòng ${check.inHouse.rooms.join(', ')}` : ''}, {check.number}</p>
        </div>
        <Badge variant={isOpen ? 'warning' : 'success'}>{isOpen ? 'Đang phục vụ' : check.status === 'VOID' ? 'Đã huỷ' : check.status === 'MERGED' ? 'Đã gộp bill' : check.settlement === 'ROOM' ? 'Đã ghi vào phòng' : folioOpen ? 'Chờ thu tiền' : 'Đã thu'}</Badge>
      </div>

      <ul className="divide-y divide-border text-sm">
        {check.items.length === 0 && <li className="py-2 text-muted-foreground">Chưa có món.</li>}
        {check.items.map((i) => (
          <li key={i.id} className={cn('py-1.5', i.voidedAt && 'text-muted-foreground line-through')}>
            <div className="flex items-center gap-2">
              <span className="w-6 tabular-nums">{i.quantity}×</span>
              <span className="min-w-0 flex-1">
                {i.name}{i.note && <span className="ml-1 text-xs text-muted-foreground">({i.note})</span>}
                {(i.course > 0 || (!i.voidedAt && !i.sentAt)) && (
                  <span className="mt-0.5 flex flex-wrap gap-1">
                    {i.course > 0 && <span className="rounded bg-muted px-1 text-2xs text-muted-foreground">{COURSE_SHORT[i.course]}</span>}
                    {!i.voidedAt && !i.sentAt && (i.held ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Đang giữ</span> : <span className="rounded-full bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">Chưa báo bếp</span>)}
                  </span>
                )}
              </span>
              <span className="tabular-nums">{vnd(String(BigInt(i.unitPrice) * BigInt(i.quantity)))}</span>
              {isOpen && canVoid && !i.voidedAt && <button className="text-xs text-destructive" onClick={() => { setVoiding(i.id); setReason(''); }}>Huỷ</button>}
            </div>
            {i.voidedAt && i.voidReason && <div className="pl-8 text-xs no-underline">Huỷ: {i.voidReason}</div>}
            {voiding === i.id && (
              <div className="mt-1 flex gap-2 pl-8">
                <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={i.sentAt ? 'Lý do (cần quản lý)' : 'Lý do'} className="flex-1 rounded border border-border px-2 py-1 text-xs" />
                <GuardButton disabled={pending} missing={[reason.trim().length < 3 && 'lý do (ít nhất 3 ký tự)']} className="rounded bg-destructive px-2 text-xs text-destructive-foreground disabled:opacity-50" onClick={() => act(() => voidItem(i.id, reason), () => setVoiding(null))}>Huỷ món</GuardButton>
                <button className="text-xs" onClick={() => setVoiding(null)}>Thôi</button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="space-y-1 border-t border-border pt-2 text-sm">
        {check.discountBp > 0 && <div className="flex justify-between"><span>Tạm tính</span><span className="tabular-nums">{vnd(check.totals.subtotal)} ₫</span></div>}
        {check.discountBp > 0 && <div className="flex justify-between text-warning"><span>Giảm {check.discountBp / 100}% {check.discountNote}</span><span className="tabular-nums">−{vnd(check.totals.discount)} ₫</span></div>}
        <div className="flex items-baseline justify-between gap-2 font-semibold"><span>Tổng, đã gồm phí và VAT</span><span className="text-xl tabular-nums">{vnd(check.totals.total)} ₫</span></div>
      </div>

      {isOpen && (
        <div className="space-y-2">
          {pendingCount > 0 && <button disabled={pending} className={cn(primary, 'w-full')} onClick={() => act(() => sendKitchen(check.id))}>Báo bếp {pendingCount} món</button>}
          {heldCourses.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {heldCourses.map((c) => <button key={c} disabled={pending} className={cn(ghost, 'flex-1 border-warning/50')} onClick={() => act(() => fireCourse(check.id, c))}>Gọi {COURSE_SHORT[c].toLowerCase()} ({check.items.filter((i) => i.held && !i.voidedAt && !i.sentAt && i.course === c).reduce((a, i) => a + i.quantity, 0)})</button>)}
            </div>
          )}
          <BillActions check={check} others={others} tables={tables} backHref={backHref} primary={pendingCount === 0} onRoom={() => setToRoom((x) => !x)} roomOpen={toRoom} onVietQr={() => act(() => settleCheck(check.id, 'DIRECT'))}
            extra={<>
              {canDiscount && <button type="button" className={ui.link} aria-expanded={disc.open} onClick={() => setDisc({ ...disc, open: !disc.open })}>Giảm giá</button>}
              {(liveItems.length === 0 || canVoid) && <button type="button" disabled={pending} className={cn(ui.link, 'text-destructive')} onClick={cancelOrder} title={liveItems.length === 0 ? 'Mở nhầm hoặc khách không gọi món' : 'Huỷ toàn bộ món, ghi lý do'}>Huỷ order</button>}
            </>}
          >
            {toRoom && (
              <div className="space-y-2 rounded-lg bg-muted p-3">
                <label className="block text-xs text-muted-foreground">Khách nhận tiền vào phòng
                  <select className={input} value={roomRes} onChange={(e) => setRoomRes(e.target.value)}>
                    <option value="">Chọn khách đang ở</option>
                    {inHouse.map((g) => <option key={g.reservationId} value={g.reservationId}>{propertyShort(g.propertyId)} · {g.rooms.join(', ')} · {g.guestName}{g.noPost ? ' · thu ngay (No-Post)' : ''}</option>)}
                  </select>
                </label>
                <button disabled={pending || !roomRes} className={cn(primary, 'w-full')} onClick={async () => { const g = inHouse.find((x) => x.reservationId === roomRes); if (await ask({ action: 'pos.settle_room', subject: `Bill ${check.number} → phòng ${g?.rooms.join(', ') ?? ''}${g ? ` (${g.guestName})` : ''}` })) act(() => settleCheck(check.id, 'ROOM', roomRes)); }}>Ghi {vnd(check.totals.total)} ₫ vào phòng</button>
              </div>
            )}
          </BillActions>
          {disc.open && (
            <div className="grid grid-cols-[70px_1fr_auto] gap-2">
              <NumInput type="number" min={0} max={50} value={disc.pct} onChange={(e) => setDisc({ ...disc, pct: Math.max(0, Math.min(50, +e.target.value || 0)) })} className={input} aria-label="Phần trăm giảm" />
              <input value={disc.note} onChange={(e) => setDisc({ ...disc, note: e.target.value })} placeholder="Tên chương trình" aria-label="Tên chương trình" className={input} />
              <button disabled={pending || (disc.pct > 0 && disc.note.trim().length < 10)} title="Ghi rõ chương trình / lý do giảm giá, tối thiểu 10 ký tự" className={primary} onClick={() => act(() => setDiscount(check.id, disc.pct, disc.note), () => setDisc({ ...disc, open: false }))}>OK</button>
            </div>
          )}
          {!canDiscount && <NeedApproval>Huỷ món, giảm giá: nhờ quản lý ca thực hiện</NeedApproval>}
        </div>
      )}

      {check.settlement === 'DIRECT' && check.folioId && folioOpen && (
        <div className="grid grid-cols-2 gap-2">
          <button disabled={pending} className={primary} onClick={() => act(() => payCashAndClose(check.folioId!), () => router.push(backHref))}>Tiền mặt</button>
          <button disabled={pending} className={ghost} onClick={() => start(async () => {
            const r = await vietQr(check.folioId!);
            if (r.error) return setErr(r.error);
            router.push(`/pay/${r.data!.paymentRef}`);
          })}>VietQR</button>
        </div>
      )}
      {check.status === 'SETTLED' && canReopen && (reopen === null ? (
        <button className={cn(ghost, 'w-full')} onClick={() => setReopen('')}>Mở lại bill</button>
      ) : (
        <div className="space-y-2 rounded-md border border-warning/40 bg-warning/5 p-2 text-sm">
          <p className="text-xs text-muted-foreground">Doanh thu đã ghi sẽ được giảm trừ{check.settlement === 'DIRECT' ? ', các khoản đã thu được ghi huỷ (trả lại khách hoặc thu lại khi tính tiền lần sau)' : ' trên folio của khách'}. Bill về trạng thái đang phục vụ để sửa món và tính tiền lại.</p>
          <input autoFocus value={reopen} onChange={(e) => setReopen(e.target.value)} placeholder="Lý do mở lại" aria-label="Lý do mở lại" className={input} />
          <div className="flex gap-2">
            <button disabled={pending || reopen.trim().length < 3} className={primary} onClick={() => act(() => reopenCheck(check.id, reopen.trim()), () => { setReopen(null); router.refresh(); })}>Mở lại bill</button>
            <button className={ghost} onClick={() => setReopen(null)}>Thôi</button>
          </div>
        </div>
      ))}
      {!isOpen && !folioOpen && <button className={cn(ghost, 'w-full')} onClick={() => router.push(backHref)}>Về sơ đồ bàn</button>}
      <Err msg={err} />
    </div>
  );
}
