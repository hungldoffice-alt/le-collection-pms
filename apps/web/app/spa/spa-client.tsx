'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { NumInput } from '@/components/ui/num-input';
import { MoneyInput } from '@/components/ui/input';
import { SPA_TIP_METHODS, SPA_TIP_METHOD_LABEL, addDays, fmtDate, type SpaTipMethod } from '@lc/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, MoreHorizontal, Plus } from 'lucide-react';
import { DateInput } from '@/components/pms/date-input';
import { ActionBar, EmptyState, PageHeader } from '@/components/pms/layout';
import { propertyShort } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useEffect, useState, useTransition } from 'react';
import { vnd, type InHouseGuest, type SpaAppointment, type SpaDay, type SpaServiceItem, type SpaSlot, type SpaTherapist } from '@/lib/api';
import { cn } from '@/lib/utils';
import { bookSpa, completeSpa, payCashAndClose, recordSpaTip, setSpaStatus, spaSlots, vietQr } from './actions';
import { ui } from '@/lib/ui';

const input = ui.input;
const primary = ui.primary;
const ghost = ui.ghost;

const CATEGORY: Record<string, string> = { FOOT: 'A · Foot care', BODY: 'B · Body treatment', FACE_HAIR: 'C · Face & hair', ORIENTAL: 'D · Oriental wellness', SIGNATURE: 'E · Combos & signature' };

const STATUS: Record<SpaAppointment['status'], string> = {
  BOOKED: 'Đã đặt',
  CHECKED_IN: 'Đã đón',
  IN_PROGRESS: 'Đang làm',
  COMPLETED: 'Xong',
  CANCELLED: 'Đã huỷ',
  NO_SHOW: 'Không đến',
};

const STATUS_CLS: Record<string, string> = {
  BOOKED: 'bg-info/10 border-info/30 text-info',
  CHECKED_IN: 'bg-warning/10 border-warning/30 text-warning',
  IN_PROGRESS: 'bg-property-harmony/10 border-property-harmony/30 text-property-harmony',
  COMPLETED: 'bg-success/10 border-success/30 text-success',
};
const STATUS_BADGE: Record<SpaAppointment['status'], 'info' | 'warning' | 'success' | 'secondary'> = { BOOKED: 'info', CHECKED_IN: 'warning', IN_PROGRESS: 'warning', COMPLETED: 'success', CANCELLED: 'secondary', NO_SHOW: 'secondary' };
const mins = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const SEX: Record<string, string> = { M: 'nam', F: 'nữ' };
const STEP = 30; // phút mỗi ô bấm trên dòng thời gian
type Preset = { therapistId?: string; time?: string };

/** Cả màn hình lịch spa: đầu trang, dòng thời gian, danh sách lịch hẹn và ngăn đặt lịch */
export function SpaBoard({ propertyId, date, today, day, inHouse }: { propertyId: string; date: string; today: string; day: SpaDay; inHouse: InHouseGuest[] }) {
  const [booking, setBooking] = useState<Preset | null>(null);
  const [view, setView] = useState<'list' | 'timeline'>('list');
  const live = day.appointments.filter((a) => a.status !== 'CANCELLED' && a.status !== 'NO_SHOW');
  const therapists = day.therapists.filter((t) => t.isActive);
  const canBook = date >= today;
  const nav = <SpaDateNav propertyId={propertyId} date={date} today={today} />;
  return (
    <div className={cn('space-y-4', canBook && 'pb-24 sm:pb-0')}>
      <PageHeader
        title="Lịch spa"
        description={`${live.length} lịch hẹn, đã xong ${day.summary.completed}, doanh thu ${vnd(day.summary.revenue)} ₫`}
        actionsFrom="sm"
        actions={<>{nav}{canBook && <button className={primary} onClick={() => setBooking({})}><Plus className="size-4" aria-hidden />Đặt lịch</button>}</>}
      />
      <div className="sm:hidden">{nav}</div>
      <div role="radiogroup" aria-label="Cách xem lịch" className={cn(ui.seg, 'sm:hidden')}>
        <button type="button" role="radio" aria-checked={view === 'list'} className={ui.segItem} onClick={() => setView('list')}>Danh sách</button>
        <button type="button" role="radio" aria-checked={view === 'timeline'} className={ui.segItem} onClick={() => setView('timeline')}>Theo kỹ thuật viên</button>
      </div>
      <div className={cn('space-y-2 sm:block', view !== 'timeline' && 'hidden')}>
        <Timeline day={day} date={date} today={today} therapists={therapists} live={live} onPick={canBook ? setBooking : undefined} />
      </div>
      <section className={cn('space-y-3 sm:block', view !== 'list' && 'hidden')}>
        <div className="hidden flex-wrap items-baseline justify-between gap-2 sm:flex">
          <h2 className="font-semibold">Lịch hẹn trong ngày</h2>
          {canBook && <p className="text-xs text-muted-foreground">Bấm ô trống trên lịch để đặt đúng giờ, đúng kỹ thuật viên</p>}
        </div>
        <AppointmentList items={day.appointments} />
      </section>
      {canBook && <ActionBar className="sm:hidden"><button className={primary} onClick={() => setBooking({})}><Plus className="size-4" aria-hidden />Đặt lịch</button></ActionBar>}
      <Sheet open={booking !== null} onOpenChange={(o) => !o && setBooking(null)}>
        <SheetContent className="sm:w-[30rem]">
          {booking && <BookingForm propertyId={propertyId} date={date} preset={booking} services={day.services.filter((s) => s.isActive)} therapists={therapists} inHouse={inHouse} onDone={() => setBooking(null)} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function SpaDateNav({ propertyId, date, today }: { propertyId: string; date: string; today: string }) {
  const router = useRouter();
  const href = (d: string) => `/spa?property=${propertyId}${d === today ? '' : `&date=${d}`}`;
  const step = cn(ghost, 'w-11 shrink-0 px-0');
  return (
    <div className="flex items-center gap-2">
      <Link className={step} href={href(addDays(date, -1))} aria-label="Ngày trước"><ChevronLeft /></Link>
      <div className="min-w-0 flex-1 sm:w-[10rem] sm:flex-none"><DateInput key={date} aria-label="Ngày xem lịch" defaultValue={date} onChange={(e) => { if (e.target.value && e.target.value !== date) router.push(href(e.target.value)); }} className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm" /></div>
      <Link className={step} href={href(addDays(date, 1))} aria-label="Ngày sau"><ChevronRight /></Link>
      {date !== today && <Link className={ghost} href={href(today)}>Hôm nay</Link>}
    </div>
  );
}

function Timeline({ day, date, today, therapists, live, onPick }: { day: SpaDay; date: string; today: string; therapists: SpaTherapist[]; live: SpaAppointment[]; onPick?: (p: Preset) => void }) {
  const open = mins(day.open);
  const span = mins(day.close) - open;
  const hours = Array.from({ length: Math.ceil(span / 60) }, (_, i) => open + i * 60);
  // ô đã qua giờ thì không mời đặt; tính sau khi trang hiện để máy chủ và trình duyệt vẽ giống nhau
  const [now, setNow] = useState(-1);
  useEffect(() => {
    const f = () => { const d = new Date(Date.now() + 7 * 3600_000); setNow(d.getUTCHours() * 60 + d.getUTCMinutes()); };
    f();
    const t = window.setInterval(f, 60_000);
    return () => window.clearInterval(t);
  }, []);
  const pct = (m: number) => `${(m / span) * 100}%`;
  if (!therapists.length) return <EmptyState title="Chưa có kỹ thuật viên" description="Thêm kỹ thuật viên ở màn hình Kỹ thuật viên rồi xếp lịch." />;
  return (
    <>
      <div tabIndex={0} role="region" aria-label="Lịch theo kỹ thuật viên" className="overflow-x-auto rounded-xl border bg-card">
        <div style={{ minWidth: 128 + hours.length * 80 }}>
          <div className="flex border-b bg-secondary text-xs text-muted-foreground">
            <div className="sticky left-0 z-10 w-32 shrink-0 bg-secondary px-3.5 py-2.5 font-semibold sm:w-36">Kỹ thuật viên</div>
            <div className="relative flex-1">{hours.map((h) => <span key={h} className="absolute inset-y-0 border-l px-2 py-2.5 tabular-nums" style={{ left: pct(h - open) }}>{hhmm(h)}</span>)}</div>
          </div>
          {therapists.map((t) => {
            const mine = live.filter((a) => a.therapistId === t.id);
            return (
              <div key={t.id} className="flex border-b last:border-b-0">
                <div className="sticky left-0 z-10 w-32 shrink-0 bg-card px-3.5 py-2.5 text-sm font-semibold sm:w-36">{t.name}<span className="block text-xs font-normal text-muted-foreground">{SEX[t.gender ?? ''] ?? ''}</span></div>
                <div className="relative h-16 flex-1">
                  {hours.map((h) => <span key={h} aria-hidden className="absolute inset-y-0 border-l" style={{ left: pct(h - open) }} />)}
                  {onPick && Array.from({ length: Math.floor(span / STEP) }, (_, i) => open + i * STEP)
                    .filter((m) => !(date === today && m < now) && !mine.some((a) => m < mins(a.end) && m + STEP > mins(a.start)))
                    .map((m) => (
                      <button key={m} type="button" tabIndex={-1} aria-label={`Đặt lịch ${hhmm(m)} với ${t.name}`} title={`Đặt lịch ${hhmm(m)}, ${t.name}`} onClick={() => onPick({ therapistId: t.id, time: hhmm(m) })}
                        className="group absolute inset-y-1.5 grid place-items-center rounded-md border-2 border-dashed border-transparent text-primary opacity-0 transition-opacity hover:border-primary hover:bg-primary/10 hover:opacity-100 focus-visible:opacity-100 active:border-primary active:bg-primary/10 active:opacity-100"
                        style={{ left: `calc(${pct(m - open)} + 2px)`, width: `calc(${pct(STEP)} - 4px)` }}>
                        <Plus className="size-4" aria-hidden />
                      </button>
                    ))}
                  {mine.map((a) => (
                    <a
                      key={a.id}
                      href={`#lich-${a.id}`}
                      title={`${a.start}–${a.end} ${a.guestName}, ${a.service.name}, ${a.resource.name}`}
                      className={cn('absolute inset-y-1.5 overflow-hidden rounded-lg border px-2 py-1 text-xs leading-tight', STATUS_CLS[a.status])}
                      style={{ left: `calc(${pct(mins(a.start) - open)} + 2px)`, width: `calc(${pct(mins(a.end) - mins(a.start))} - 4px)` }}
                    >
                      <span className="block truncate font-semibold">{a.guestName}</span>
                      <span className="mt-0.5 block truncate">{a.inHouse ? `P.${a.inHouse.rooms.join(', ')}, ` : ''}{a.service.name}</span>
                    </a>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {(['BOOKED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'] as const).map((k) => <span key={k} className="flex items-center gap-1.5"><span aria-hidden className={cn('inline-block size-3 rounded border', STATUS_CLS[k])} />{STATUS[k]}</span>)}
      </div>
    </>
  );
}

/** Ngăn đặt lịch: điền sẵn giờ và kỹ thuật viên của ô vừa bấm */
function BookingForm({ propertyId, date, preset, services, therapists, inHouse, onDone }: { propertyId: string; date: string; preset: Preset; services: SpaServiceItem[]; therapists: SpaTherapist[]; inHouse: InHouseGuest[]; onDone: () => void }) {
  const presetTherapist = therapists.find((t) => t.id === preset.therapistId);
  const does = (t: SpaTherapist | undefined, s: SpaServiceItem) => !t?.serviceIds?.length || t.serviceIds.includes(s.id);
  const [serviceId, setServiceId] = useState((services.find((s) => does(presetTherapist, s) && (s.pax ?? 1) === 1) ?? services[0])?.id ?? '');
  // người làm: '' tự xếp theo xoay tua, 'F' / 'M' tự xếp theo giới tính, còn lại là mã kỹ thuật viên
  const [who, setWho] = useState(preset.therapistId ?? '');
  const gender = who === 'F' || who === 'M' ? who : '';
  const therapistId = gender ? '' : who;
  const [slots, setSlots] = useState<SpaSlot[] | null>(null);
  const [time, setTime] = useState(preset.time ?? '');
  const [therapistId2, setTherapistId2] = useState('');
  const [requested, setRequested] = useState(false);
  const [requested2, setRequested2] = useState(false);
  const [guestName2, setGuestName2] = useState('');
  const [guestKind, setGuestKind] = useState<'inhouse' | 'walkin'>(inHouse.length ? 'inhouse' : 'walkin');
  const [reservationId, setReservationId] = useState('');
  const [error, setError] = useState('');
  const [promo, setPromo] = useState(false);
  const [discountPct, setDiscountPct] = useState(0);
  const [discountNote, setDiscountNote] = useState('');
  const service = services.find((s) => s.id === serviceId);
  const pax = service?.pax ?? 1;
  const groups = Object.entries(services.reduce<Record<string, SpaServiceItem[]>>((g, s) => ((g[s.category] ??= []).push(s), g), {}));
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!serviceId) return;
    let stop = false;
    setSlots(null);
    spaSlots(propertyId, serviceId, date, gender || undefined).then((r) => { if (!stop) { setSlots(r.data?.slots ?? []); if (r.error) setError(r.error); } });
    return () => { stop = true; };
  }, [propertyId, serviceId, date, gender]);

  const byId = (id: string) => therapists.find((t) => t.id === id);
  const times = (slots ?? []).filter((s) => !therapistId || s.therapistIds.includes(therapistId));
  const slot = times.find((s) => s.time === time);
  // giữ thứ tự xoay tua máy chủ trả về: người đầu danh sách là người nhận tua kế tiếp
  const free = (slots?.find((s) => s.time === time)?.therapistIds ?? []).map(byId).filter((t): t is SpaTherapist => !!t);
  const clash = slots !== null && !!time && !slot;
  const total = service ? (BigInt(service.price) * BigInt(100 - discountPct)) / 100n : 0n;
  const endOf = (t: string) => hhmm(mins(t) + (service?.durationMin ?? 0));

  function submit(fd: FormData) {
    setError('');
    if (!slot) return setError('Chọn giờ còn trống trước khi đặt.');
    if (guestKind === 'inhouse' && !reservationId) return setError('Chọn khách đang ở, hoặc chuyển sang Khách vãng lai.');
    if (discountPct > 0 && discountNote.trim().length < 3) return setError('Nhập tên chương trình khuyến mãi.');
    const body: Record<string, unknown> = { serviceId, startsAt: `${date}T${time}:00+07:00`, note: fd.get('note') || undefined };
    if (discountPct > 0) Object.assign(body, { discountPct, discountNote });
    if (therapistId) Object.assign(body, { therapistId, requested: requested || undefined });
    else if (gender) body.therapistGender = gender;
    if (pax > 1) {
      if (therapistId2) Object.assign(body, { therapistId2, requested2: requested2 || undefined });
      if (guestName2.trim()) body.guestName2 = guestName2.trim();
    }
    if (guestKind === 'inhouse') body.reservationId = reservationId;
    else {
      body.guestName = fd.get('guestName');
      if (fd.get('guestPhone')) body.guestPhone = fd.get('guestPhone');
    }
    start(async () => {
      const r = await bookSpa(propertyId, body);
      if (r.error) return setError(r.error);
      onDone();
    });
  }
  const label = 'block text-xs text-muted-foreground';

  return (
    <form action={submit} className="flex min-h-full flex-1 flex-col gap-4">
      <SheetHeader><SheetTitle>Đặt lịch spa</SheetTitle><SheetDescription>{[byId(therapistId)?.name, time && `${time}`].filter(Boolean).join(', ')}{therapistId || time ? ' ngày' : 'Ngày'} {fmtDate(date)}</SheetDescription></SheetHeader>
      <label className={label}>Dịch vụ
        <select className={input} value={serviceId} onChange={(e) => { setServiceId(e.target.value); setTherapistId2(''); }}>
          {groups.map(([cat, list]) => (
            <optgroup key={cat} label={CATEGORY[cat] ?? cat}>
              {list.map((s) => <option key={s.id} value={s.id}>{s.name}{(s.pax ?? 1) > 1 ? ' (đôi)' : ''}{s.vipOnly ? ' (VIP)' : ''}{/\d\s*(phút|')/.test(s.name) ? '' : `, ${s.durationMin} phút`}, {vnd(s.price)} ₫</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>Giờ
          <select className={input} value={slot ? time : ''} disabled={slots === null} onChange={(e) => { setTime(e.target.value); setTherapistId2(''); }}>
            <option value="">{slots === null ? 'Đang tải…' : times.length === 0 ? 'Hết giờ trống' : 'Chọn giờ'}</option>
            {times.map((s) => <option key={s.time} value={s.time}>{s.time} đến {endOf(s.time)}{therapistId ? '' : `, ${s.therapistIds.length} người rảnh`}</option>)}
          </select>
        </label>
        <label className={label}>{pax > 1 ? 'Người làm cho khách 1' : 'Kỹ thuật viên'}
          <select className={input} value={who} onChange={(e) => { setWho(e.target.value); setRequested(false); if (e.target.value === therapistId2) setTherapistId2(''); }}>
            <option value="">Tự xếp theo xoay tua{!who && slot && free[0] ? ` (${free[0].name})` : ''}</option>
            <option value="F">Nữ, tự xếp</option>
            <option value="M">Nam, tự xếp</option>
            {therapists.map((t) => <option key={t.id} value={t.id}>{t.name}{service && !does(t, service) ? ' (không làm dịch vụ này)' : time && slots && !gender && !free.some((x) => x.id === t.id) ? ' (bận giờ này)' : ''}</option>)}
          </select>
        </label>
      </div>
      {clash && <p className="text-sm text-warning">{byId(therapistId) ? `${byId(therapistId)!.name} không nhận được lúc ${time}` : `Không còn chỗ lúc ${time}`} với dịch vụ này{service ? ` (${service.durationMin} phút)` : ''}. {times[0] ? 'Chọn giờ khác hoặc đổi kỹ thuật viên.' : 'Đổi kỹ thuật viên hoặc dịch vụ.'}</p>}
      {therapistId && <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" className="size-5" checked={requested} onChange={(e) => setRequested(e.target.checked)} />Khách yêu cầu đích danh, không tính lượt xoay tua</label>}
      {pax > 1 && (
        <>
          <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Liệu trình đôi: hai khách, hai kỹ thuật viên cùng giờ, một phòng đôi.{service?.vipOnly ? ' Chỉ xếp phòng VIP.' : ''}</p>
          <label className={label}>Người làm cho khách 2
            <select className={input} value={therapistId2} onChange={(e) => { setTherapistId2(e.target.value); if (!e.target.value) setRequested2(false); }}>
              <option value="">Tự xếp theo xoay tua</option>
              {free.filter((t) => t.id !== therapistId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          {therapistId2 && <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" className="size-5" checked={requested2} onChange={(e) => setRequested2(e.target.checked)} />Khách 2 yêu cầu đích danh</label>}
        </>
      )}
      {pax === 1 && service?.vipOnly && <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Dịch vụ VIP: chỉ xếp phòng VIP.</p>}
      <div className="space-y-1">
        <span className="text-xs text-muted-foreground">Khách</span>
        <div role="radiogroup" aria-label="Loại khách" className={ui.seg}>
          <button type="button" role="radio" aria-checked={guestKind === 'inhouse'} className={ui.segItem} onClick={() => setGuestKind('inhouse')}>Khách lưu trú</button>
          <button type="button" role="radio" aria-checked={guestKind === 'walkin'} className={ui.segItem} onClick={() => setGuestKind('walkin')}>Khách vãng lai</button>
        </div>
      </div>
      {guestKind === 'inhouse' ? (
        <label className={label}>Khách đang ở
          <select className={input} value={reservationId} onChange={(e) => setReservationId(e.target.value)}>
            <option value="">{inHouse.length ? 'Chọn khách' : 'Không có khách đang ở'}</option>
            {inHouse.map((g) => <option key={g.reservationId} value={g.reservationId}>Phòng {g.rooms.join(', ')}, {g.guestName} ({propertyShort(g.propertyId)})</option>)}
          </select>
        </label>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>Tên khách<input name="guestName" required minLength={2} className={input} /></label>
          <label className={label}>Điện thoại<input name="guestPhone" inputMode="tel" className={input} /></label>
        </div>
      )}
      {pax > 1 && <label className={label}>Tên khách thứ hai (không bắt buộc)<input value={guestName2} onChange={(e) => setGuestName2(e.target.value)} className={input} /></label>}
      <label className={label}>Ghi chú<input name="note" placeholder="Dị ứng, lực massage" className={input} /></label>
      {promo ? (
        <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">Khuyến mãi</span>
            <button type="button" onClick={() => { setDiscountPct(20); setDiscountNote('Christmas & New Year'); }} className={ui.small}>Christmas & New Year −20%</button>
          </div>
          <div className="grid grid-cols-[5.5rem_1fr] gap-2">
            <label className={label}>Giảm %<NumInput type="number" min={0} max={50} value={discountPct} onChange={(e) => setDiscountPct(Math.max(0, Math.min(50, +e.target.value || 0)))} className={input} /></label>
            <label className={label}>Tên chương trình<input value={discountNote} onChange={(e) => setDiscountNote(e.target.value)} className={input} disabled={!discountPct} /></label>
          </div>
          <button type="button" className={ui.link} onClick={() => { setPromo(false); setDiscountPct(0); setDiscountNote(''); }}>Bỏ khuyến mãi</button>
        </div>
      ) : <button type="button" className={cn(ui.link, '-ml-2 self-start')} onClick={() => setPromo(true)}>Thêm khuyến mãi</button>}
      <div className="sticky bottom-[calc(-1.25rem-env(safe-area-inset-bottom))] mt-auto space-y-3 border-t bg-card pb-5 pt-3">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex items-baseline justify-between gap-2 font-semibold"><span>{pax > 1 ? 'Mỗi khách trả' : 'Khách trả'}</span><span className="text-xl tabular-nums">{discountPct > 0 && service && <span className="mr-2 text-sm font-normal text-muted-foreground line-through">{vnd(service.price)}</span>}{vnd(total.toString())} ₫</span></div>
        <button disabled={pending} className={cn(primary, 'w-full')}>{pending ? 'Đang đặt…' : slot ? `Đặt lịch ${time}` : 'Đặt lịch'}</button>
      </div>
    </form>
  );
}

export function AppointmentList({ items }: { items: SpaAppointment[] }) {
  if (!items.length) return <EmptyState title="Chưa có lịch hẹn trong ngày" description="Bấm Đặt lịch, hoặc bấm ô trống của kỹ thuật viên trên lịch." />;
  const dead = (a: SpaAppointment) => a.status === 'CANCELLED' || a.status === 'NO_SHOW';
  const list = [...items].sort((a, b) => Number(dead(a)) - Number(dead(b)) || a.start.localeCompare(b.start));
  const next = list.find((a) => a.status === 'BOOKED')?.id;
  return (
    <ul className="space-y-3 sm:space-y-0 sm:divide-y sm:rounded-xl sm:border sm:bg-card">
      {list.map((a) => <AppointmentRow key={a.id} a={a} next={a.id === next} />)}
    </ul>
  );
}

function AppointmentRow({ a, next }: { a: SpaAppointment; next: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [tip, setTip] = useState('');
  const [tipMethod, setTipMethod] = useState<SpaTipMethod>('CASH');
  const [editTip, setEditTip] = useState(false);
  const act = (fn: () => Promise<{ error?: string }>) => start(async () => {
    setError('');
    const r = await fn();
    if (r.error) setError(r.error);
  });
  const dead = a.status === 'CANCELLED' || a.status === 'NO_SHOW';
  const hasTip = !!a.tipAmount && a.tipAmount !== '0';
  const money = a.settlement === 'ROOM' ? 'đã ghi vào phòng' : a.settlement === 'SPA' ? (a.folioStatus === 'CLOSED' ? 'đã thu' : 'chờ thu tiền') : '';
  const menu = a.status === 'BOOKED' || a.status === 'CHECKED_IN' || (a.status === 'COMPLETED' && !editTip);

  return (
    <li id={`lich-${a.id}`} className={cn('scroll-mt-24 rounded-xl border bg-card p-3.5 target:bg-primary/5 sm:rounded-none sm:border-0', dead && 'text-muted-foreground')}>
      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,1.6fr)_auto] sm:items-center">
        <div className="flex items-center justify-between gap-2 font-semibold tabular-nums"><span className="whitespace-nowrap">{a.start}–{a.end}</span><Badge variant={STATUS_BADGE[a.status]} className="sm:hidden">{STATUS[a.status]}</Badge></div>
        <div className="min-w-0 font-semibold">
          {a.guestName}
          {(a.inHouse || a.pairId || a.requested) && <span className="block text-xs font-normal text-muted-foreground">{[a.inHouse && `${propertyShort(a.inHouse.propertyId)} phòng ${a.inHouse.rooms.join(', ')}`, a.pairId && 'liệu trình đôi', a.requested && 'khách yêu cầu đích danh'].filter(Boolean).join(', ')}</span>}
        </div>
        <div className="min-w-0 text-sm text-muted-foreground">
          <span className="block">{a.service.name}{/\d\s*(phút|')/.test(a.service.name) ? '' : `, ${mins(a.end) - mins(a.start)} phút`}</span>
          <span className="block text-xs">{a.therapist.name}, {a.resource.name.charAt(0).toLowerCase() + a.resource.name.slice(1)}{a.note ? `, ${a.note}` : ''}</span>
          {a.discountBp > 0 && <span className="block text-xs text-warning">Giảm {a.discountBp / 100}%: {a.discountNote}</span>}
          {hasTip && <span className="block text-xs text-success">Tip {vnd(a.tipAmount!)} ₫{a.tipMethod ? `, ${SPA_TIP_METHOD_LABEL[a.tipMethod]}` : ''}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end sm:gap-3">
          <span className="text-sm font-semibold tabular-nums">{vnd(a.price)} ₫</span>
          {money && <span className={cn('text-xs', money === 'chờ thu tiền' ? 'font-medium text-warning' : 'text-muted-foreground')}>{money}</span>}
          <Badge variant={STATUS_BADGE[a.status]} className="hidden sm:inline-flex">{STATUS[a.status]}</Badge>
          <span className="flex w-full gap-2 sm:w-auto [&>button:first-child]:flex-1 sm:[&>button:first-child]:flex-none">
            {a.status === 'BOOKED' && <button disabled={pending} className={next ? primary : ghost} onClick={() => act(() => setSpaStatus(a.id, 'CHECKED_IN'))}>Đón khách</button>}
            {a.status === 'CHECKED_IN' && <button disabled={pending} className={ghost} onClick={() => act(() => setSpaStatus(a.id, 'IN_PROGRESS'))}>Bắt đầu</button>}
            {a.settlement === 'SPA' && a.folioId && a.folioStatus === 'OPEN' && (
              <>
                <button disabled={pending} className={primary} onClick={() => act(() => payCashAndClose(a.folioId!))}>Thu tiền mặt</button>
                <button disabled={pending} className={ghost} onClick={() => start(async () => {
                  const r = await vietQr(a.folioId!);
                  if (r.error) return setError(r.error);
                  router.push(`/pay/${r.data!.paymentRef}`);
                })}>VietQR</button>
              </>
            )}
            {menu && !cancelling && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><button className={cn(ghost, 'w-11 px-0')} disabled={pending} aria-label={`Thao tác khác cho lịch ${a.start} ${a.guestName}`}><MoreHorizontal className="size-4" /></button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {a.status === 'BOOKED' && <DropdownMenuItem className="min-h-11" onSelect={() => act(() => setSpaStatus(a.id, 'NO_SHOW'))}>Khách không đến</DropdownMenuItem>}
                  {(a.status === 'BOOKED' || a.status === 'CHECKED_IN') && <DropdownMenuItem destructive className="min-h-11" onSelect={() => setCancelling(true)}>Huỷ lịch</DropdownMenuItem>}
                  {a.status === 'COMPLETED' && <DropdownMenuItem className="min-h-11" onSelect={() => { setTip(hasTip ? a.tipAmount! : ''); setTipMethod(a.tipMethod ?? 'CASH'); setEditTip(true); }}>{hasTip ? 'Sửa tip' : 'Ghi tip'}</DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </span>
        </div>
      </div>
      {(a.status === 'CHECKED_IN' || a.status === 'IN_PROGRESS' || editTip) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3 text-sm sm:justify-end">
          <span className="text-muted-foreground">Tip cho kỹ thuật viên</span>
          <MoneyInput value={tip} onValueChange={setTip} className="w-32" aria-label="Tiền tip" placeholder="0" />
          <select value={tipMethod} onChange={(e) => setTipMethod(e.target.value as SpaTipMethod)} className={cn(input, 'w-60')} aria-label="Hình thức tip">
            {SPA_TIP_METHODS.map((m) => <option key={m} value={m}>{SPA_TIP_METHOD_LABEL[m]}</option>)}
          </select>
          {editTip ? (
            <>
              <button disabled={pending || !/^\d+$/.test(tip)} className={primary} onClick={() => act(async () => { const r = await recordSpaTip(a.id, tip, tipMethod); if (!r.error) setEditTip(false); return r; })}>Lưu tip</button>
              <button className={ghost} onClick={() => setEditTip(false)}>Thôi</button>
            </>
          ) : (
            <>
              <button disabled={pending} className={a.reservationId ? ghost : primary} onClick={() => act(() => completeSpa(a.id, 'SPA', { amount: tip, method: tipMethod }))}>Xong, thu tại spa</button>
              {a.reservationId && <button disabled={pending} className={primary} onClick={() => act(() => completeSpa(a.id, 'ROOM', { amount: tip, method: tipMethod }))}>Xong, ghi vào phòng</button>}
            </>
          )}
        </div>
      )}
      {cancelling && (
        <div className="mt-3 flex flex-wrap gap-2 rounded-lg bg-muted p-3">
          <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do huỷ" aria-label="Lý do huỷ" className={cn(input, 'min-w-40 flex-1')} />
          <GuardButton disabled={pending} missing={[!reason.trim() && 'lý do']} className={ui.danger} onClick={() => act(async () => { const r = await setSpaStatus(a.id, 'CANCELLED', reason); if (!r.error) setCancelling(false); return r; })}>Huỷ lịch</GuardButton>
          <button className={ghost} onClick={() => setCancelling(false)}>Thôi</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </li>
  );
}
