'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, X } from 'lucide-react';
import type { Availability, BookingCatalog, GuestRow } from '@/lib/api';
import { Money } from '@/components/pms/layout';
import { RoomStatusBadge } from '@/components/pms/status';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addWaitlist, availability, createReservation } from '../actions';
import { lookupGuests } from '../../guests/actions';
import { GuestFlags } from '../../guests/ui';

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const nightsOf = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));

type Picked = { roomId: string; number: string; typeName: string; rate: string };

export function NewReservationForm({ propertyId, businessDate, walkIn, catalog, initial }: { propertyId: string; businessDate: string; walkIn: boolean; catalog: BookingCatalog; initial: { checkIn: string; checkOut?: string; roomId?: string } }) {
  const router = useRouter();
  const sources = catalog.sources.filter((s) => s.isActive);
  const [stay, setStay] = useState({ checkIn: initial.checkIn, checkOut: initial.checkOut ?? addDays(initial.checkIn, 1) });
  const [channel, setChannel] = useState(walkIn ? 'Walk-in' : sources[0]?.name ?? 'DIRECT');
  const [segment, setSegment] = useState('');
  const [guest, setGuest] = useState({ fullName: '', phone: '', email: '', nationality: '' });
  const [known, setKnown] = useState<GuestRow | null>(null);
  const [matches, setMatches] = useState<GuestRow[] | null>(null);
  const [searching, startSearch] = useTransition();
  const findGuest = () => startSearch(async () => setMatches(await lookupGuests(guest.phone.trim() || guest.fullName.trim())));
  const [pax, setPax] = useState({ adults: 2, children: 0 });
  const [note, setNote] = useState('');
  const [special, setSpecial] = useState('');
  const [trip, setTrip] = useState({ eta: '', arrivalFlight: '', pickup: false, etd: '', departureFlight: '', dropoff: false });
  const [avail, setAvail] = useState<Availability | null>(null);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const nights = nightsOf(stay.checkIn, stay.checkOut);
  const defaultSegment = sources.find((s) => s.name === channel)?.defaultSegment ?? '';

  const search = (preselect?: string) =>
    start(async () => {
      setErr('');
      const r = await availability(propertyId, stay.checkIn, stay.checkOut);
      if (r.error || !r.data) return setErr(r.error ?? 'Không tải được phòng trống');
      setAvail(r.data);
      // giữ các phòng đã chọn nếu vẫn còn trống
      const free = new Set(r.data.roomTypes.flatMap((t) => t.rooms.map((x) => x.id)));
      setPicked((p) => {
        const kept = p.filter((x) => free.has(x.roomId));
        if (preselect && free.has(preselect) && !kept.some((x) => x.roomId === preselect)) {
          const t = r.data!.roomTypes.find((t) => t.rooms.some((x) => x.id === preselect))!;
          kept.push({ roomId: preselect, number: t.rooms.find((x) => x.id === preselect)!.number, typeName: t.name, rate: t.baseRate });
        }
        return kept;
      });
    });
  useEffect(() => {
    if (initial.roomId || walkIn) search(initial.roomId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (t: Availability['roomTypes'][number], room: { id: string; number: string }) =>
    setPicked((p) => (p.some((x) => x.roomId === room.id) ? p.filter((x) => x.roomId !== room.id) : [...p, { roomId: room.id, number: room.number, typeName: t.name, rate: t.baseRate }]));
  const total = useMemo(() => picked.reduce((a, x) => a + (/^\d+$/.test(x.rate) ? BigInt(x.rate) : 0n), 0n) * BigInt(nights), [picked, nights]);
  const stale = avail && (avail.from !== stay.checkIn || avail.to !== stay.checkOut);
  const ready = guest.fullName.trim().length >= 2 && picked.length > 0 && nights > 0 && !stale && picked.every((x) => /^\d+$/.test(x.rate));

  const submit = () =>
    start(async () => {
      setErr('');
      const g = Object.fromEntries(Object.entries(guest).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
      const r = await createReservation({
        propertyId, guest: g, ...(known ? { guestId: known.id } : {}), checkIn: stay.checkIn, checkOut: stay.checkOut, channel, segment: segment || undefined,
        adults: pax.adults, children: pax.children, note: note.trim() || undefined, specialRequest: special.trim() || undefined, walkIn: walkIn || undefined,
        rooms: picked.map((x) => ({ roomId: x.roomId, ratePerNight: x.rate })),
        ...tripBody(),
      });
      if (r.error || !r.data) return setErr(r.error ?? 'Không tạo được đặt phòng');
      router.push(`/reservations/${r.data.id}?created=1`);
    });
  const tripBody = () => ({
    eta: trip.eta || undefined, etd: trip.etd || undefined, arrivalFlight: trip.arrivalFlight.trim() || undefined, departureFlight: trip.departureFlight.trim() || undefined,
    pickup: trip.pickup || undefined, dropoff: trip.dropoff || undefined,
  });

  /** Hạng phòng đã hết: đưa khách vào danh sách chờ (chưa giữ phòng). */
  const waitlist = (roomTypeId: string) =>
    start(async () => {
      setErr('');
      if (guest.fullName.trim().length < 2) return setErr('Nhập họ tên khách trước khi đưa vào danh sách chờ');
      const g = Object.fromEntries(Object.entries(guest).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
      const r = await addWaitlist({
        propertyId, guest: g, checkIn: stay.checkIn, checkOut: stay.checkOut, roomTypeId, rooms: 1, channel, segment: segment || undefined,
        adults: pax.adults, children: pax.children, note: note.trim() || undefined, specialRequest: special.trim() || undefined,
      });
      if (r.error || !r.data) return setErr(r.error ?? 'Không đưa được vào danh sách chờ');
      router.push(`/reservations/${r.data.id}?created=1`);
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Ngày ở và nguồn</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="text-xs text-muted-foreground">Ngày đến
              <input type="date" className={ui.input} min={businessDate} value={stay.checkIn} disabled={walkIn} onChange={(e) => setStay((s) => ({ checkIn: e.target.value, checkOut: s.checkOut > e.target.value ? s.checkOut : addDays(e.target.value, 1) }))} />
            </label>
            <label className="text-xs text-muted-foreground">Ngày đi
              <input type="date" className={ui.input} min={addDays(stay.checkIn, 1)} value={stay.checkOut} onChange={(e) => setStay((s) => ({ ...s, checkOut: e.target.value }))} />
            </label>
            <label className="text-xs text-muted-foreground">Nguồn đặt
              <select className={ui.input} value={channel} onChange={(e) => setChannel(e.target.value)}>
                {sources.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                {!sources.some((s) => s.name === channel) && <option value={channel}>{channel}</option>}
              </select>
            </label>
            <label className="text-xs text-muted-foreground">Phân khúc
              <select className={ui.input} value={segment} onChange={(e) => setSegment(e.target.value)}>
                <option value="">{defaultSegment ? `Theo nguồn (${defaultSegment})` : 'Chưa chọn'}</option>
                {catalog.segments.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button className={ui.primary} disabled={pending || nights < 1} onClick={() => search()}>Tìm phòng trống</button>
            <span className="text-sm text-muted-foreground">{nights} đêm</span>
            {stale && <span className="text-xs text-warning">Ngày đã đổi: bấm tìm lại để cập nhật phòng trống.</span>}
          </div>
        </section>

        {avail && (
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <h2 className="font-medium">Chọn phòng</h2>
            {avail.roomTypes.map((t) => (
              <div key={t.id} className="space-y-2 border-t pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{t.name} <span className="text-xs font-normal text-muted-foreground">tối đa {t.maxAdults} NL</span></span>
                  <span className="text-xs text-muted-foreground">còn {t.available}/{t.totalRooms} · từ <Money value={t.baseRate} />/đêm</span>
                </div>
                {t.rooms.length === 0 ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>Hết phòng trong các ngày này.</span>
                    {!walkIn && <button type="button" className={ui.small} disabled={pending || !!stale} onClick={() => waitlist(t.id)}>Đưa vào danh sách chờ</button>}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {t.rooms.map((r) => {
                      const on = picked.some((x) => x.roomId === r.id);
                      return (
                        <button key={r.id} type="button" aria-pressed={on} onClick={() => toggle(t, r)} className={cn('inline-flex h-11 min-w-16 items-center justify-center gap-1 rounded-lg border px-3 text-sm tabular-nums sm:h-9', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}>
                          {on && <Check className="size-3.5" />}{r.number}
                          {walkIn && r.hkStatus !== 'CLEAN' && r.hkStatus !== 'INSPECTED' && <span className="sr-only">(chưa sạch)</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
                {walkIn && t.rooms.some((r) => r.hkStatus === 'DIRTY') && <p className="text-xs text-muted-foreground">Phòng bẩn: {t.rooms.filter((r) => r.hkStatus === 'DIRTY').map((r) => r.number).join(', ')}. Báo buồng phòng dọn trước khi giao.</p>}
              </div>
            ))}
          </section>
        )}

        <section className="space-y-3 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Khách</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {known ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-accent/30 p-3 text-sm sm:col-span-2">
                <span className="flex flex-wrap items-center gap-2">Khách cũ: <span className="font-medium">{known.fullName}</span><GuestFlags vip={known.vip} blacklisted={known.blacklisted} /><span className="text-xs text-muted-foreground">{known.stays} lần ở</span></span>
                <button type="button" className={ui.small} onClick={() => setKnown(null)}>Bỏ chọn</button>
              </div>
            ) : (
              <label className="text-xs text-muted-foreground sm:col-span-2">Họ tên khách đặt
                <span className="flex gap-2">
                  <input className={cn(ui.input, 'flex-1')} value={guest.fullName} onChange={(e) => { setGuest((g) => ({ ...g, fullName: e.target.value })); setMatches(null); }} autoComplete="off" />
                  <button type="button" className={cn(ui.small, 'mt-1 h-11 shrink-0 sm:h-10')} disabled={searching || (guest.fullName.trim().length < 2 && guest.phone.trim().length < 4)} onClick={findGuest}>Tìm khách cũ</button>
                </span>
              </label>
            )}
            {!known && matches && (
              <div className="sm:col-span-2">
                {matches.length === 0 ? <p className="text-xs text-muted-foreground">Không thấy hồ sơ cũ, hệ thống sẽ tạo hồ sơ mới.</p> : (
                  <ul className="divide-y rounded-lg border text-sm">
                    {matches.map((m) => (
                      <li key={m.id}>
                        <button type="button" className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-accent/40" onClick={() => { setKnown(m); setGuest((g) => ({ ...g, fullName: m.fullName, nationality: g.nationality || (m.nationality ?? '') })); setMatches(null); }}>
                          <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{m.fullName}</span><GuestFlags vip={m.vip} blacklisted={m.blacklisted} /></span>
                          <span className="text-xs text-muted-foreground">{[m.phone, m.email, `${m.stays} lần ở`].filter(Boolean).join(', ')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <label className="text-xs text-muted-foreground">Điện thoại<input className={ui.input} inputMode="tel" value={guest.phone} onChange={(e) => setGuest((g) => ({ ...g, phone: e.target.value }))} /></label>
            <label className="text-xs text-muted-foreground">Email<input className={ui.input} type="email" value={guest.email} onChange={(e) => setGuest((g) => ({ ...g, email: e.target.value }))} /></label>
            <label className="text-xs text-muted-foreground">Quốc tịch<input className={ui.input} placeholder="VN, KR, RU…" value={guest.nationality} onChange={(e) => setGuest((g) => ({ ...g, nationality: e.target.value.toUpperCase() }))} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-muted-foreground">Người lớn<input className={ui.input} type="number" min={1} max={20} value={pax.adults} onChange={(e) => setPax((p) => ({ ...p, adults: Math.max(1, +e.target.value || 1) }))} /></label>
              <label className="text-xs text-muted-foreground">Trẻ em<input className={ui.input} type="number" min={0} max={20} value={pax.children} onChange={(e) => setPax((p) => ({ ...p, children: Math.max(0, +e.target.value || 0) }))} /></label>
            </div>
            <label className="text-xs text-muted-foreground">Giờ đến dự kiến<input type="time" className={ui.input} value={trip.eta} onChange={(e) => setTrip((t) => ({ ...t, eta: e.target.value }))} /></label>
            <label className="text-xs text-muted-foreground">Chuyến bay đến<input className={ui.input} placeholder="VN1233" value={trip.arrivalFlight} onChange={(e) => setTrip((t) => ({ ...t, arrivalFlight: e.target.value.toUpperCase() }))} /></label>
            <label className="text-xs text-muted-foreground">Giờ đi dự kiến<input type="time" className={ui.input} value={trip.etd} onChange={(e) => setTrip((t) => ({ ...t, etd: e.target.value }))} /></label>
            <label className="text-xs text-muted-foreground">Chuyến bay đi<input className={ui.input} value={trip.departureFlight} onChange={(e) => setTrip((t) => ({ ...t, departureFlight: e.target.value.toUpperCase() }))} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={trip.pickup} onChange={(e) => setTrip((t) => ({ ...t, pickup: e.target.checked }))} />Đón sân bay</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={trip.dropoff} onChange={(e) => setTrip((t) => ({ ...t, dropoff: e.target.checked }))} />Tiễn sân bay</label>
            <label className="text-xs text-muted-foreground sm:col-span-2">Yêu cầu đặc biệt<input className={ui.input} placeholder="Tầng cao, giường phụ, đón sân bay…" value={special} onChange={(e) => setSpecial(e.target.value)} /></label>
            <label className="text-xs text-muted-foreground sm:col-span-2">Ghi chú nội bộ<textarea className={cn(ui.input, 'h-20 py-2')} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </div>
        </section>
      </div>

      <aside className="h-fit space-y-3 rounded-xl border bg-card p-4 lg:sticky lg:top-4">
        <h2 className="font-medium">Tóm tắt</h2>
        <p className="text-sm text-muted-foreground">{stay.checkIn.split('-').reverse().join('/')} → {stay.checkOut.split('-').reverse().join('/')} · {nights} đêm · {channel}</p>
        {picked.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa chọn phòng. Bấm “Tìm phòng trống” rồi chọn số phòng.</p>
        ) : (
          <ul className="space-y-2">
            {picked.map((x) => (
              <li key={x.roomId} className="flex items-center gap-2 text-sm">
                <span className="w-12 font-semibold tabular-nums">{x.number}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{x.typeName}</span>
                <label className="sr-only" htmlFor={`rate-${x.roomId}`}>Giá mỗi đêm phòng {x.number}</label>
                <input id={`rate-${x.roomId}`} inputMode="numeric" className={cn(ui.input, 'w-28 text-right')} value={x.rate} onChange={(e) => setPicked((p) => p.map((y) => (y.roomId === x.roomId ? { ...y, rate: e.target.value.replace(/\D/g, '') } : y)))} />
                <button type="button" aria-label={`Bỏ phòng ${x.number}`} className="rounded p-1 hover:bg-muted" onClick={() => setPicked((p) => p.filter((y) => y.roomId !== x.roomId))}><X className="size-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-baseline justify-between border-t pt-3">
          <span className="text-sm">Tiền phòng</span>
          <span className="text-lg font-semibold">{money(total)} ₫</span>
        </div>
        <p className="text-2xs text-muted-foreground">Giá mỗi đêm đã gồm phí phục vụ 5% và VAT. Sửa giá trực tiếp ở từng phòng.</p>
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <button className={cn(ui.primary, 'w-full')} disabled={!ready || pending} onClick={submit}>{walkIn ? 'Tạo và nhận phòng' : 'Tạo đặt phòng'}</button>
        {!ready && <p className="text-2xs text-muted-foreground">Cần họ tên khách và ít nhất một phòng.</p>}
      </aside>
    </div>
  );
}
