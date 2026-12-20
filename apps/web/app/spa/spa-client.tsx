'use client';
import { NumInput } from '@/components/ui/num-input';
import { MoneyInput } from '@/components/ui/input';
import { SPA_TIP_METHODS, SPA_TIP_METHOD_LABEL, type SpaTipMethod } from '@lc/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { vnd, type InHouseGuest, type SpaAppointment, type SpaServiceItem, type SpaSlot, type SpaTherapist } from '@/lib/api';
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

export function BookingForm({ propertyId, date, services, therapists, inHouse }: { propertyId: string; date: string; services: SpaServiceItem[]; therapists: SpaTherapist[]; inHouse: InHouseGuest[] }) {
  const [serviceId, setServiceId] = useState(services[0]?.id ?? '');
  const [gender, setGender] = useState('');
  const [slots, setSlots] = useState<SpaSlot[] | null>(null);
  const [time, setTime] = useState('');
  const [therapistId, setTherapistId] = useState('');
  const [therapistId2, setTherapistId2] = useState('');
  const [requested, setRequested] = useState(false);
  const [requested2, setRequested2] = useState(false);
  const [guestName2, setGuestName2] = useState('');
  const [guestKind, setGuestKind] = useState<'inhouse' | 'walkin'>(inHouse.length ? 'inhouse' : 'walkin');
  const [reservationId, setReservationId] = useState('');
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [discountPct, setDiscountPct] = useState(0);
  const [discountNote, setDiscountNote] = useState('');
  const service = services.find((s) => s.id === serviceId);
  const pax = service?.pax ?? 1;
  const groups = Object.entries(services.reduce<Record<string, SpaServiceItem[]>>((g, s) => ((g[s.category] ??= []).push(s), g), {}));
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!serviceId) return;
    setSlots(null);
    setTime('');
    spaSlots(propertyId, serviceId, date, gender || undefined).then((r) => setSlots(r.data?.slots ?? []));
  }, [propertyId, serviceId, date, gender]);

  const slot = slots?.find((s) => s.time === time);
  // giữ thứ tự xoay tua máy chủ trả về: người đầu danh sách là người nhận tua kế tiếp
  const freeTherapists = (slot?.therapistIds ?? []).map((id) => therapists.find((t) => t.id === id)).filter((t): t is SpaTherapist => !!t);
  const pickTherapist = (id: string) => { setTherapistId(id); if (!id) setRequested(false); if (id && id === therapistId2) setTherapistId2(''); };

  function submit(fd: FormData) {
    setMsg({});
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
      if (r.error) return setMsg({ error: r.error });
      const a = r.data as { start: string; therapistName: string; resourceName: string };
      setMsg({ ok: `Đã đặt ${a.start} · KTV ${a.therapistName} · ${a.resourceName}` });
      setTime('');
      setTherapistId('');
      setTherapistId2('');
      setRequested(false);
      setRequested2(false);
      setGuestName2('');
      spaSlots(propertyId, serviceId, date, gender || undefined).then((x) => setSlots(x.data?.slots ?? []));
    });
  }

  return (
    <form action={submit} className="space-y-3 rounded-lg border border-border p-4">
      <h2 className="font-semibold">Đặt lịch</h2>
      <label className="block text-sm">Dịch vụ
        <select className={input} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {groups.map(([cat, list]) => (
            <optgroup key={cat} label={CATEGORY[cat] ?? cat}>
              {list.map((s) => <option key={s.id} value={s.id}>{s.name}{(s.pax ?? 1) > 1 ? ' (đôi)' : ''}{s.vipOnly ? ' · VIP' : ''} · {vnd(s.price)} ₫</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="block text-sm">Kỹ thuật viên
        <select className={input} value={gender} onChange={(e) => { setGender(e.target.value); setTherapistId(''); }}>
          <option value="">Không yêu cầu</option>
          <option value="F">Nữ</option>
          <option value="M">Nam</option>
        </select>
      </label>
      <div className="text-sm">
        <div className="mb-1">Giờ trống</div>
        {slots === null ? <p className="text-muted-foreground">Đang tải…</p> : slots.length === 0 ? <p className="text-muted-foreground">Hết giờ trống trong ngày</p> : (
          <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            {slots.map((s) => (
              <button type="button" key={s.time} onClick={() => { setTime(s.time); setTherapistId(''); setTherapistId2(''); setRequested(false); setRequested2(false); }} aria-pressed={s.time === time} aria-label={`${s.time}, còn ${s.therapistIds.length} kỹ thuật viên trống`} title={`Còn ${s.therapistIds.length} kỹ thuật viên trống`} className={cn('inline-flex min-h-9 items-center gap-1.5 rounded border px-2.5 py-1 text-sm tabular-nums', s.time === time ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>
                <span className="font-medium">{s.time}</span>
                <span aria-hidden className={cn('rounded-full px-1.5 text-xs', s.time === time ? 'bg-white/20' : 'bg-muted text-muted-foreground')}>{s.therapistIds.length} KTV</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {pax > 1 && <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Liệu trình đôi: hai khách, hai kỹ thuật viên cùng giờ, một phòng đôi.{service?.vipOnly ? ' Chỉ xếp phòng VIP.' : ''}</p>}
      {pax === 1 && service?.vipOnly && <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Dịch vụ VIP: chỉ xếp phòng VIP.</p>}
      {slot && (
        <div className="space-y-2">
          <label className="block text-sm">{pax > 1 ? 'Người làm cho khách 1' : 'Chọn người làm'}
            <select className={input} value={therapistId} onChange={(e) => pickTherapist(e.target.value)}>
              <option value="">Tự xếp theo xoay tua{freeTherapists[0] ? ` (kế tiếp: ${freeTherapists[0].name})` : ''}</option>
              {freeTherapists.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          {therapistId && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={requested} onChange={(e) => setRequested(e.target.checked)} />Khách yêu cầu đích danh (không tính vào lượt xoay tua)</label>
          )}
          {pax > 1 && (
            <>
              <label className="block text-sm">Người làm cho khách 2
                <select className={input} value={therapistId2} onChange={(e) => { setTherapistId2(e.target.value); if (!e.target.value) setRequested2(false); }}>
                  <option value="">Tự xếp theo xoay tua</option>
                  {freeTherapists.filter((t) => t.id !== therapistId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              {therapistId2 && (
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={requested2} onChange={(e) => setRequested2(e.target.checked)} />Khách 2 yêu cầu đích danh</label>
              )}
            </>
          )}
        </div>
      )}
      <div className="flex gap-2 text-sm">
        <button type="button" onClick={() => setGuestKind('inhouse')} className={cn('flex-1 rounded-md border px-2 py-1.5', guestKind === 'inhouse' ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Khách lưu trú</button>
        <button type="button" onClick={() => setGuestKind('walkin')} className={cn('flex-1 rounded-md border px-2 py-1.5', guestKind === 'walkin' ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Khách vãng lai</button>
      </div>
      {guestKind === 'inhouse' ? (
        <select aria-label="Đặt phòng của khách" className={input} value={reservationId} onChange={(e) => setReservationId(e.target.value)} required>
          <option value="">Chọn khách đang ở</option>
          {inHouse.map((g) => <option key={g.reservationId} value={g.reservationId}>{g.propertyId} · {g.rooms.join(', ')} · {g.guestName}</option>)}
        </select>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <input name="guestName" required minLength={2} placeholder="Tên khách" aria-label="Tên khách" className={input} />
          <input name="guestPhone" placeholder="Điện thoại" aria-label="Điện thoại" className={input} />
        </div>
      )}
      {pax > 1 && <input value={guestName2} onChange={(e) => setGuestName2(e.target.value)} placeholder="Tên khách thứ hai (không bắt buộc)" aria-label="Tên khách thứ hai (không bắt buộc)" className={input} />}
      <input name="note" placeholder="Ghi chú (dị ứng, lực massage…)" aria-label="Ghi chú (dị ứng, lực massage…)" className={input} />
      <div className="space-y-2 rounded-md bg-muted p-3 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span>Khuyến mãi</span>
          <button type="button" onClick={() => { setDiscountPct(20); setDiscountNote('Christmas & New Year'); }} className="rounded border border-brand-gold px-2 py-0.5 text-xs text-brand">Christmas & New Year −20%</button>
        </div>
        <div className="grid grid-cols-[80px_1fr] gap-2">
          <NumInput type="number" min={0} max={50} value={discountPct} onChange={(e) => setDiscountPct(Math.max(0, Math.min(50, +e.target.value || 0)))} className={input} aria-label="Phần trăm giảm" />
          <input value={discountNote} onChange={(e) => setDiscountNote(e.target.value)} placeholder="Tên chương trình" aria-label="Tên chương trình" className={input} disabled={!discountPct} />
        </div>
        {service && <div className="text-right">{pax > 1 ? 'Mỗi khách trả' : 'Khách trả'} <b>{vnd(String((BigInt(service.price) * BigInt(100 - discountPct)) / 100n))} ₫</b>{discountPct > 0 && <span className="ml-1 text-muted-foreground line-through">{vnd(service.price)}</span>}</div>}
      </div>
      <button disabled={pending || !time || (guestKind === 'inhouse' && !reservationId) || (discountPct > 0 && discountNote.trim().length < 3)} className={cn(primary, 'w-full py-2')}>{pending ? 'Đang đặt…' : time ? `Đặt lịch ${time}` : 'Chọn giờ'}</button>
      {msg.ok && <p className="text-sm text-success">{msg.ok}</p>}
      {msg.error && <p className="text-sm text-destructive">{msg.error}</p>}
    </form>
  );
}

export function AppointmentList({ items }: { items: SpaAppointment[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Chưa có lịch hẹn trong ngày.</p>;
  return (
    <ul className="space-y-2">
      {items.map((a) => <AppointmentRow key={a.id} a={a} />)}
    </ul>
  );
}

function AppointmentRow({ a }: { a: SpaAppointment }) {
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

  return (
    <li className={cn('rounded-lg border border-border p-3', dead && 'opacity-50')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="font-semibold tabular-nums">{a.start}–{a.end}</span>
          <span className="ml-2 font-medium">{a.guestName}</span>
          {a.inHouse && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">{a.inHouse.propertyId} · phòng {a.inHouse.rooms.join(', ')}</span>}
          {a.pairId && <span className="ml-2 rounded bg-info/10 px-1.5 py-0.5 text-xs text-info">Đôi</span>}
          {a.requested && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">Khách yêu cầu</span>}
        </div>
        <span className="text-xs text-muted-foreground">{STATUS[a.status]}{a.settlement === 'ROOM' ? ' · đã ghi vào phòng' : a.settlement === 'SPA' ? (a.folioStatus === 'CLOSED' ? ' · đã thu' : ' · chờ thu tiền') : ''}</span>
      </div>
      <div className="mt-0.5 text-sm text-muted-foreground">
        {a.service.name} · {a.therapist.name} · {a.resource.name} · {vnd(a.price)} ₫
        {a.discountBp > 0 && <span className="ml-1 rounded bg-warning/10 px-1.5 text-xs text-warning">−{a.discountBp / 100}% {a.discountNote}</span>}
        {a.note ? ` · ${a.note}` : ''}
        {a.tipAmount && a.tipAmount !== '0' && <span className="ml-1 rounded bg-success/10 px-1.5 text-xs text-success">Tip {vnd(a.tipAmount)} ₫{a.tipMethod ? ` · ${SPA_TIP_METHOD_LABEL[a.tipMethod]}` : ''}</span>}
      </div>
      {(a.status === 'CHECKED_IN' || a.status === 'IN_PROGRESS' || editTip) && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Tip cho kỹ thuật viên</span>
          <MoneyInput value={tip} onValueChange={setTip} className="w-32" aria-label="Tiền tip" placeholder="0" />
          <select value={tipMethod} onChange={(e) => setTipMethod(e.target.value as SpaTipMethod)} className={cn(input, 'w-60 py-1.5')} aria-label="Hình thức tip">
            {SPA_TIP_METHODS.map((m) => <option key={m} value={m}>{SPA_TIP_METHOD_LABEL[m]}</option>)}
          </select>
          {editTip && (
            <>
              <button disabled={pending || !/^\d+$/.test(tip)} className={primary} onClick={() => act(async () => { const r = await recordSpaTip(a.id, tip, tipMethod); if (!r.error) setEditTip(false); return r; })}>Lưu tip</button>
              <button className={ghost} onClick={() => setEditTip(false)}>Thôi</button>
            </>
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {a.status === 'BOOKED' && <button disabled={pending} className={primary} onClick={() => act(() => setSpaStatus(a.id, 'CHECKED_IN'))}>Đón khách</button>}
        {a.status === 'CHECKED_IN' && <button disabled={pending} className={ghost} onClick={() => act(() => setSpaStatus(a.id, 'IN_PROGRESS'))}>Bắt đầu</button>}
        {(a.status === 'CHECKED_IN' || a.status === 'IN_PROGRESS') && (
          <>
            {a.reservationId && <button disabled={pending} className={primary} onClick={() => act(() => completeSpa(a.id, 'ROOM', { amount: tip, method: tipMethod }))}>Xong · ghi vào phòng</button>}
            <button disabled={pending} className={a.reservationId ? ghost : primary} onClick={() => act(() => completeSpa(a.id, 'SPA', { amount: tip, method: tipMethod }))}>Xong · thu tại spa</button>
          </>
        )}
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
        {a.status === 'COMPLETED' && !editTip && (
          <button disabled={pending} className={ghost} onClick={() => { setTip(a.tipAmount && a.tipAmount !== '0' ? a.tipAmount : ''); setTipMethod(a.tipMethod ?? 'CASH'); setEditTip(true); }}>{a.tipAmount && a.tipAmount !== '0' ? 'Sửa tip' : 'Ghi tip'}</button>
        )}
        {a.status === 'BOOKED' && !cancelling && <button disabled={pending} className={ghost} onClick={() => act(() => setSpaStatus(a.id, 'NO_SHOW'))}>Không đến</button>}
        {(a.status === 'BOOKED' || a.status === 'CHECKED_IN') && !cancelling && <button disabled={pending} className={ghost} onClick={() => setCancelling(true)}>Huỷ</button>}
        {cancelling && (
          <span className="flex flex-1 gap-2">
            <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do huỷ" aria-label="Lý do huỷ" className={cn(input, 'py-1.5')} />
            <button disabled={pending || !reason.trim()} className={primary} onClick={() => act(async () => { const r = await setSpaStatus(a.id, 'CANCELLED', reason); if (!r.error) setCancelling(false); return r; })}>Huỷ lịch</button>
            <button className={ghost} onClick={() => setCancelling(false)}>Thôi</button>
          </span>
        )}
      </div>
      {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
    </li>
  );
}
