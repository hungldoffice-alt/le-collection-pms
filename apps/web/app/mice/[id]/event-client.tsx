'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { BedDouble, CalendarPlus, Plus, Receipt, Send, Trash2, X } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input, MoneyInput, NativeSelect, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { money } from '@/lib/format';
import { DateInput } from '@/components/pms/date-input';
import { cn } from '@/lib/utils';
import { freeRooms } from '../../sales/actions';
import { addItem, addSession, bookFromBlock, cancelSession, completeTask, deleteItem, issueBeo, setMilestones, postCharges, setBlock, setEventBilling, setEventStatus, setReservationBilling } from '../actions';
import { type DepositMilestone, type EventTask, MILESTONE_LABEL, type BeoCategory, type BillingRoute, type EventStatus, type FunctionSpace, type Setup, BILLING_HINT, BILLING_LABEL, CATEGORY_LABEL, SETUP_LABEL, STATUS_ACTION } from '../types';
import { ui } from '@/lib/ui';

type R = { error?: string };
/** Chạy một thao tác máy chủ, hiện lỗi tại chỗ, làm mới trang khi xong */
function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const act = (fn: () => Promise<R & { data?: unknown }>, ok?: (d: unknown) => string | void, after?: () => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      const m = ok?.(r.data);
      if (m) setMsg(m);
      after?.();
      router.refresh();
    });
  return { pending, err, msg, act };
}

const NEGATIVE: EventStatus[] = ['CANCELLED', 'LOST'];

export function StatusActions({ id, next, mobile }: { id: string; next: EventStatus[]; mobile?: boolean }) {
  const { pending, err, act } = useAct();
  const [reason, setReason] = useState('');
  const [neg, setNeg] = useState<EventStatus | ''>('');
  const forward = next.filter((s) => !NEGATIVE.includes(s));
  const negative = next.filter((s) => NEGATIVE.includes(s));
  return (
    <>
      {negative.length > 0 && (
        <Dialog>
          <DialogTrigger asChild><Button variant="outline" className={cn(mobile && 'h-12 flex-1')}>{mobile ? 'Huỷ, mất' : negative.map((s) => STATUS_ACTION[s]).join(' / ')}</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Kết thúc sự kiện không thành</DialogTitle>
              <DialogDescription>Không gian và khối phòng được nhả ngay. Folio tổng (nếu có) vẫn mở để thu phí huỷ hoặc hoàn cọc.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-2">
                {negative.map((s) => (
                  <Button key={s} variant={neg === s ? 'default' : 'outline'} onClick={() => setNeg(s)}>{STATUS_ACTION[s]}</Button>
                ))}
              </div>
              <Field label="Lý do" htmlFor="neg-reason" hint="Ghi rõ để kinh doanh rút kinh nghiệm: giá, ngày, đối thủ, khách huỷ."><Textarea id="neg-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              {err && <Alert variant="destructive">{err}</Alert>}
            </div>
            <DialogFooter>
              <DialogClose asChild><Button variant="outline">Giữ nguyên</Button></DialogClose>
              <GuardButton as={Button} variant="destructive" disabled={pending || !neg} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => act(() => setEventStatus(id, neg, reason.trim()))}>Xác nhận</GuardButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {forward.map((s, i) => (
        <Button key={s} disabled={pending} variant={i === 0 ? 'default' : 'outline'} className={cn(mobile && 'h-12 flex-1')} onClick={() => act(() => setEventStatus(id, s))}>
          {STATUS_ACTION[s]}
        </Button>
      ))}
      {err && !negative.length && <span className="text-sm text-destructive">{err}</span>}
      {err && negative.length > 0 && <span className="basis-full text-sm text-destructive sm:basis-auto">{err}</span>}
    </>
  );
}

export function IssueBeoButton({ id, blocked }: { id: string; blocked?: string | false }) {
  const { pending, err, msg, act } = useAct();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <GuardButton as={Button} variant="outline" disabled={pending} blocked={blocked} onClick={() => act(() => issueBeo(id), (d) => `Đã phát hành BEO bản ${(d as { version: number }).version}`)}><Send />Phát hành BEO</GuardButton>
      {(err || msg) && <span className={cn('text-sm', err ? 'text-destructive' : 'text-success')}>{err || msg}</span>}
    </span>
  );
}

export function PostChargesButton({ id, pending: count }: { id: string; pending: number }) {
  const { pending, err, msg, act } = useAct();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <GuardButton as={Button} variant="outline" disabled={pending} blocked={(count === 0 && 'Chưa chọn mục nào.')} onClick={() => act(() => postCharges(id), (d) => { const r = d as { lines: number; gross: string }; return r.lines ? `Đã ghi ${r.lines} dòng, ${money(r.gross)} ₫ vào folio tổng` : 'Chưa có buổi nào đến ngày để ghi'; })}>
        <Receipt />Ghi doanh thu vào folio{count ? ` (${count})` : ''}
      </GuardButton>
      {(err || msg) && <span className={cn('text-sm', err ? 'text-destructive' : 'text-success')}>{err || msg}</span>}
    </span>
  );
}

export function SessionForm({ eventId, spaces, defaults }: { eventId: string; spaces: FunctionSpace[]; defaults: { date: string; pax: number } }) {
  const { pending, err, act } = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ spaceId: spaces[0]?.id ?? '', title: '', date: defaults.date, start: '08:00', end: '12:00', setup: 'THEATRE' as Setup, pax: String(defaults.pax), note: '', setupMinutes: '', teardownMinutes: '' });
  const space = spaces.find((s) => s.id === f.spaceId);
  const cap = space?.capacity[f.setup];
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><CalendarPlus />Thêm buổi</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Thêm buổi</DialogTitle>
          <DialogDescription>Giờ kết thúc nhỏ hơn giờ bắt đầu nghĩa là kết thúc sau nửa đêm.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tên buổi" htmlFor="ss-title" className="sm:col-span-2"><Input id="ss-title" value={f.title} onChange={set('title')} placeholder="Khai mạc, tiệc trưa, gala dinner" /></Field>
          <Field label="Không gian" htmlFor="ss-space"><NativeSelect id="ss-space" value={f.spaceId} onChange={set('spaceId')}>{spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect></Field>
          <Field label="Kiểu bố trí" htmlFor="ss-setup" hint={cap ? `Tối đa ${cap} khách` : 'Không gian này không bố trí được kiểu này'}>
            <NativeSelect id="ss-setup" value={f.setup} onChange={set('setup')}>{(Object.keys(SETUP_LABEL) as Setup[]).map((k) => <option key={k} value={k} disabled={!space?.capacity[k]}>{SETUP_LABEL[k]}{space?.capacity[k] ? ` (${space.capacity[k]})` : ''}</option>)}</NativeSelect>
          </Field>
          <Field label="Ngày" htmlFor="ss-date"><Input id="ss-date" type="date" value={f.date} onChange={set('date')} /></Field>
          <Field label="Số khách" htmlFor="ss-pax"><Input id="ss-pax" type="number" inputMode="numeric" min={1} value={f.pax} onChange={set('pax')} aria-invalid={!!cap && Number(f.pax) > cap} /></Field>
          <Field label="Bắt đầu" htmlFor="ss-start"><Input id="ss-start" type="time" value={f.start} onChange={set('start')} /></Field>
          <Field label="Kết thúc" htmlFor="ss-end"><Input id="ss-end" type="time" value={f.end} onChange={set('end')} /></Field>
          <Field label="Phút dựng trước giờ bắt đầu" htmlFor="ss-setupm" hint={`Để trống: theo không gian (${space?.setupMinutes ?? 0} phút)`}><Input id="ss-setupm" type="number" inputMode="numeric" min={0} max={720} value={f.setupMinutes} onChange={set('setupMinutes')} /></Field>
          <Field label="Phút dọn sau giờ kết thúc" htmlFor="ss-teardown" hint={`Để trống: theo không gian (${space?.teardownMinutes ?? 0} phút)`}><Input id="ss-teardown" type="number" inputMode="numeric" min={0} max={720} value={f.teardownMinutes} onChange={set('teardownMinutes')} /></Field>
          <Field label="Ghi chú vận hành" htmlFor="ss-note" className="sm:col-span-2"><Textarea id="ss-note" value={f.note} onChange={set('note')} placeholder="Sân khấu, backdrop, bàn đón khách, lối đi xe lăn" /></Field>
        </div>
        {err && <Alert variant="destructive">{err}</Alert>}
        <DialogFooter>
          <GuardButton as={Button} size="touch" className="w-full sm:h-9 sm:w-auto" disabled={pending || !cap} missing={[f.title.length < 2 && 'tiêu đề (ít nhất 2 ký tự)']} onClick={() => act(() => addSession(eventId, { ...f, pax: Number(f.pax), note: f.note || undefined, setupMinutes: f.setupMinutes === '' ? undefined : Number(f.setupMinutes), teardownMinutes: f.teardownMinutes === '' ? undefined : Number(f.teardownMinutes) }), undefined, () => setOpen(false))}>Thêm buổi</GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelSessionButton({ id }: { id: string }) {
  const { pending, err, act } = useAct();
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="ghost" size="icon" aria-label="Huỷ buổi"><X /></Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Huỷ buổi này?</DialogTitle><DialogDescription>Không gian được nhả. Các dòng BEO của buổi không còn tính vào sự kiện.</DialogDescription></DialogHeader>
        {err && <Alert variant="destructive">{err}</Alert>}
        <DialogFooter>
          <DialogClose asChild><Button variant="outline">Giữ buổi</Button></DialogClose>
          <Button variant="destructive" disabled={pending} onClick={() => act(() => cancelSession(id))}>Huỷ buổi</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteItemButton({ id }: { id: string }) {
  const { pending, act } = useAct();
  return <Button variant="ghost" size="icon" aria-label="Xoá dòng" disabled={pending} onClick={() => act(() => deleteItem(id))}><Trash2 className="text-muted-foreground" /></Button>;
}

export function ItemForm({ sessionId, pax }: { sessionId: string; pax: number }) {
  const { pending, err, act } = useAct();
  const empty = { category: 'FOOD' as BeoCategory, description: '', quantity: String(pax), unitPrice: '', note: '' };
  const [f, setF] = useState(empty);
  const total = f.unitPrice && Number(f.quantity) ? BigInt(f.unitPrice) * BigInt(Number(f.quantity)) : 0n;
  return (
    <div className="space-y-2 rounded-lg bg-muted/50 p-3">
      <div className="grid gap-2 sm:grid-cols-[9rem_1fr_5rem_9rem]">
        <NativeSelect aria-label="Loại" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as BeoCategory, quantity: ['ROOM_RENTAL', 'AV', 'DECOR'].includes(e.target.value) ? '1' : f.quantity })}>
          {(Object.keys(CATEGORY_LABEL) as BeoCategory[]).map((k) => <option key={k} value={k}>{CATEGORY_LABEL[k]}</option>)}
        </NativeSelect>
        <Input aria-label="Mô tả" placeholder="Món, đồ uống, thiết bị" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <Input aria-label="Số lượng" type="number" inputMode="numeric" min={1} value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} />
        <MoneyInput aria-label="Đơn giá đã gồm phí và VAT" placeholder="Đơn giá" value={f.unitPrice} onValueChange={(v) => setF({ ...f, unitPrice: v })} />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input aria-label="Ghi chú cho bộ phận" placeholder="Ghi chú cho bếp, bar, kỹ thuật (không bắt buộc)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <GuardButton as={Button} className="shrink-0" disabled={pending} missing={[f.description.length < 2 && 'mô tả (ít nhất 2 ký tự)', !Number(f.quantity) && 'số lượng', f.unitPrice === '' && 'đơn giá']} onClick={() => act(() => addItem(sessionId, { ...f, quantity: Number(f.quantity), note: f.note || undefined }), undefined, () => setF(empty))}>
          <Plus />Thêm{total > 0n ? ` ${money(String(total))} ₫` : ''}
        </GuardButton>
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
    </div>
  );
}

export function BlockForm({ eventId, types, defaults }: { eventId: string; types: { id: string; code: string; name: string }[]; defaults: { from: string; to: string } }) {
  const { pending, err, msg, act } = useAct();
  const lastNight = defaults.to > defaults.from ? new Date(Date.parse(defaults.to + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10) : defaults.from;
  const [f, setF] = useState({ roomTypeId: types[0]?.id ?? '', from: defaults.from, to: lastNight, rooms: '5', rate: '' });
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><BedDouble className="size-4" />Đặt khối phòng</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Hạng phòng" htmlFor="bl-type" className="col-span-2"><NativeSelect id="bl-type" value={f.roomTypeId} onChange={(e) => setF({ ...f, roomTypeId: e.target.value })}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</NativeSelect></Field>
          <Field label="Đêm đầu" htmlFor="bl-from"><Input id="bl-from" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="Đêm cuối" htmlFor="bl-to"><Input id="bl-to" type="date" value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label="Số phòng mỗi đêm" htmlFor="bl-rooms" hint="0 để bỏ khối các đêm này"><Input id="bl-rooms" type="number" inputMode="numeric" min={0} value={f.rooms} onChange={(e) => setF({ ...f, rooms: e.target.value })} /></Field>
          <Field label="Giá đoàn mỗi đêm" htmlFor="bl-rate"><MoneyInput id="bl-rate" value={f.rate} onValueChange={(v) => setF({ ...f, rate: v })} /></Field>
        </div>
        {(err || msg) && <Alert variant={err ? 'destructive' : 'success'}>{err || msg}</Alert>}
        <GuardButton as={Button} className="w-full sm:w-auto" disabled={pending} missing={[!f.roomTypeId && 'hạng phòng', f.rate === '' && 'giá']} onClick={() => act(() => setBlock(eventId, { ...f, rooms: Number(f.rooms) }), () => 'Đã cập nhật khối phòng')}>Lưu khối phòng</GuardButton>
      </CardContent>
    </Card>
  );
}

export function BookFromBlock({ eventId, propertyId, checkIn, types }: { eventId: string; propertyId: string; checkIn: string; types: { id: string; name: string }[] }) {
  const { pending, err, msg, act } = useAct();
  const next = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
  const [f, setF] = useState({ fullName: '', phone: '', checkIn, checkOut: next(checkIn), roomId: '' });
  const [rooms, setRooms] = useState<{ id: string; number: string; type: string }[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const load = async () => {
    setLoadErr('');
    const r = await freeRooms(propertyId, f.checkIn, f.checkOut, types.map((t) => t.id));
    if (r.error) return setLoadErr(r.error);
    setRooms(r.data ?? []);
    setF((x) => ({ ...x, roomId: r.data?.[0]?.id ?? '' }));
  };
  return (
    <Card>
      <CardHeader><CardTitle>Đặt phòng cho khách trong đoàn</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Họ tên khách" htmlFor="bk-name" className="col-span-2"><Input id="bk-name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="Nhận phòng" htmlFor="bk-in"><Input id="bk-in" type="date" value={f.checkIn} onChange={(e) => { setF({ ...f, checkIn: e.target.value }); setRooms(null); }} /></Field>
          <Field label="Trả phòng" htmlFor="bk-out"><Input id="bk-out" type="date" value={f.checkOut} min={next(f.checkIn)} onChange={(e) => { setF({ ...f, checkOut: e.target.value }); setRooms(null); }} /></Field>
          <Field label="Phòng" htmlFor="bk-room" className="col-span-2">
            {rooms === null ? (
              <Button variant="outline" className="w-full" onClick={load}>Tìm phòng trống trong khối</Button>
            ) : rooms.length ? (
              <NativeSelect id="bk-room" value={f.roomId} onChange={(e) => setF({ ...f, roomId: e.target.value })}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.number} ({r.type})</option>)}</NativeSelect>
            ) : (
              <p className={ui.empty}>Không còn phòng trống thuộc các hạng trong khối.</p>
            )}
          </Field>
        </div>
        {(err || msg || loadErr) && <Alert variant={err || loadErr ? 'destructive' : 'success'}>{err || loadErr || msg}</Alert>}
        <GuardButton as={Button}
          className="w-full sm:w-auto"
          disabled={pending} missing={[f.fullName.length < 2 && 'họ tên (ít nhất 2 ký tự)', !f.roomId && 'phòng']}
          onClick={() =>
            act(
              () => bookFromBlock(eventId, { guest: { fullName: f.fullName }, checkIn: f.checkIn, checkOut: f.checkOut, roomIds: [f.roomId] }),
              (d) => { const r = d as { code: string; block: { overNights: string[] } }; return `Đã đặt ${r.code}${r.block.overNights.length ? ', vượt khối một số đêm' : ''}`; },
              () => { setF({ ...f, fullName: '', roomId: '' }); setRooms(null); },
            )
          }
        >
          Đặt phòng theo giá đoàn
        </GuardButton>
      </CardContent>
    </Card>
  );
}

const ROUTES: BillingRoute[] = ['GUEST', 'ROOM', 'ALL'];

/** Quy tắc thanh toán của phòng đoàn: chọn cho cả đoàn, có thể áp dụng lại cho phòng đã đặt */
export function BillingForm({ eventId, current, reservations, hasFolio }: { eventId: string; current: BillingRoute; reservations: number; hasFolio: boolean }) {
  const [route, setRoute] = useState<BillingRoute>(current);
  const [apply, setApply] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader><CardTitle>Ai trả tiền phòng đoàn</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div role="radiogroup" aria-label="Quy tắc thanh toán phòng đoàn" className="grid gap-2 sm:grid-cols-3">
          {ROUTES.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={route === r} onClick={() => setRoute(r)} className={cn('min-h-11 rounded-lg border p-3 text-left text-sm', route === r ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'bg-card hover:bg-muted')}>
              <span className="block font-medium">{BILLING_LABEL[r]}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{BILLING_HINT[r]}</span>
            </button>
          ))}
        </div>
        {reservations > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={apply} onChange={(e) => setApply(e.target.checked)} />
            Áp dụng cho {reservations} phòng đã đặt (khoản đã ghi giữ nguyên ở folio cũ)
          </label>
        )}
        {!hasFolio && route !== 'GUEST' && <p className="text-xs text-muted-foreground">Folio tổng mở khi chốt sự kiện; trước đó khoản phát sinh vẫn ghi vào folio của khách.</p>}
        <div className="flex flex-wrap items-center gap-3">
          <GuardButton as={Button} disabled={pending} blocked={route === current && !apply && 'Chưa đổi gì: quy tắc đang chọn là quy tắc đang lưu.'} onClick={() => start(async () => { const r = await setEventBilling(eventId, route, apply); setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: `Đã lưu${r.data?.reservationsChanged ? `, đổi ${r.data.reservationsChanged} phòng` : ''}` }); })}>Lưu quy tắc</GuardButton>
          {msg && <span role="status" className={cn('text-sm', msg.ok ? 'text-success' : 'text-destructive')}>{msg.text}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

/** Đổi riêng một phòng (trưởng đoàn, VIP) */
export function ReservationBillingSelect({ id, value, disabled }: { id: string; value: BillingRoute; disabled?: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end">
      <NativeSelect aria-label="Ai trả cho phòng này" className="h-9 w-auto text-xs" value={value} disabled={disabled || pending} onChange={(e) => start(async () => setErr((await setReservationBilling(id, e.target.value)).error ?? null))}>
        {ROUTES.map((r) => <option key={r} value={r}>{BILLING_LABEL[r]}</option>)}
      </NativeSelect>
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Phase 50: mốc đặt cọc, đối chiếu với tiền đã thu trên folio tổng */
export function MilestonesCard({ eventId, items, canEdit, endDate }: { eventId: string; items: DepositMilestone[]; canEdit: boolean; endDate: string }) {
  const { pending, err, msg, act } = useAct();
  const [rows, setRows] = useState(items.map((m) => ({ label: m.label, dueDate: m.dueDate, amount: m.amount })));
  const [editing, setEditing] = useState(false);
  const total = rows.reduce((a, r) => a + (r.amount ? BigInt(r.amount) : 0n), 0n);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle>Mốc đặt cọc</CardTitle>{canEdit && !editing && <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Sửa mốc</Button>}</CardHeader>
      <CardContent className="space-y-3">
        {!editing ? (
          items.length ? (
            <ul className="divide-y rounded-lg border text-sm">
              {items.map((m) => (
                <li key={m.seq} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  {/* Tên mốc cần ít nhất 12rem: thẻ hẹp (điện thoại) thì hạn, số tiền, trạng thái tự xuống dòng dưới, không bóp tên còn mỗi dòng một chữ */}
                  <span className="min-w-[12rem] flex-1 font-medium">{m.label}</span>
                  <span className="text-xs text-muted-foreground">Hạn {fmtDate(m.dueDate)}</span>
                  <span className="tabular-nums">{money(m.covered)} / {money(m.amount)} ₫</span>
                  <span className={cn('rounded px-1.5 py-0.5 text-xs', m.status === 'PAID' ? 'bg-success/10 text-success' : m.status === 'OVERDUE' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}>{MILESTONE_LABEL[m.status]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={ui.empty}>Chưa có mốc cọc. Thêm các mốc (ký hợp đồng, 30 ngày trước sự kiện…) để theo dõi tiền thu trên folio tổng.</p>
          )
        ) : (
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_10rem_10rem_auto]">
                <Input aria-label="Tên mốc" placeholder="Ký hợp đồng" value={r.label} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <DateInput aria-label="Hạn" value={r.dueDate} max={endDate} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))} />
                <MoneyInput aria-label="Số tiền" value={r.amount} onValueChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: v } : x)))} />
                <Button variant="ghost" size="icon" aria-label="Bỏ mốc" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={rows.length >= 12} onClick={() => setRows([...rows, { label: '', dueDate: '', amount: '' }])}><Plus />Thêm mốc</Button>
              <span className="text-sm text-muted-foreground">Tổng {money(String(total))} ₫ (thành tiền cọc yêu cầu)</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <GuardButton as={Button} disabled={pending} missing={[rows.some((r) => r.label.trim().length < 2) && 'tên mốc (ít nhất 2 ký tự)', rows.some((r) => !r.dueDate) && 'hạn', rows.some((r) => !r.amount) && 'số tiền']} onClick={() => act(() => setMilestones(eventId, rows), () => 'Đã lưu mốc cọc', () => setEditing(false))}>Lưu mốc</GuardButton>
              <Button variant="outline" onClick={() => setEditing(false)}>Thôi</Button>
            </div>
          </div>
        )}
        {(err || msg) && <Alert variant={err ? 'destructive' : 'success'}>{err || msg}</Alert>}
      </CardContent>
    </Card>
  );
}

/** Phase 50: đánh dấu xong một việc BEO của bộ phận */
export function TaskDoneButton({ id }: { id: string }) {
  const { pending, err, act } = useAct();
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => completeTask(id))}>Xong</Button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Việc sinh từ BEO phát hành trước bản [143] lưu ngày của buổi dạng 2027-01-05 trong phần mô tả: khi hiện thì đổi sang dd/mm/yyyy */
const dmyInText = (s: string) => s.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');

export function TaskList({ tasks, canDo }: { tasks: EventTask[]; canDo: boolean }) {
  if (!tasks.length) return <p className="text-sm text-muted-foreground">Phát hành BEO để tạo việc cho bếp, kỹ thuật và đội dựng / dọn.</p>;
  return (
    <ul className="divide-y rounded-lg border text-sm">
      {tasks.map((t) => (
        <li key={t.id} className={cn('flex flex-wrap items-start gap-3 px-3 py-2', t.status === 'DONE' && 'opacity-60')}>
          {/* Điện thoại: giờ làm đứng riêng một dòng, nhường bề ngang cho tên việc; từ 640px mới thành cột bên trái */}
          <div className="basis-full text-xs tabular-nums text-muted-foreground sm:w-28 sm:shrink-0 sm:basis-auto">{fmtDateTime(t.dueAt)}</div>
          <div className="min-w-0 flex-1">
            <div className="font-medium">{t.title}</div>
            <div className="text-xs text-muted-foreground">{t.departmentLabel}{t.event ? ` · ${t.event.code} ${t.event.name}` : ''}</div>
            {t.detail && <div className="mt-1 whitespace-pre-line text-xs">{dmyInText(t.detail)}</div>}
          </div>
          {t.status === 'DONE' ? <span className="text-xs text-success">Xong · {t.doneBy}</span> : canDo && <TaskDoneButton id={t.id} />}
        </li>
      ))}
    </ul>
  );
}
