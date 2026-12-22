'use client';
import { fmtDate, codeLabel } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { NumInput } from '@/components/ui/num-input';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, X } from 'lucide-react';
import { MEAL_PLAN_VI, type Availability, type BookingCatalog, type GuestRow, type MealPlan, type RatePlan, type RateQuote } from '@/lib/api';
import { Money } from '@/components/pms/layout';
import { RoomStatusBadge } from '@/components/pms/status';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { TENTATIVE_REASONS, defaultOption, fromVnInput, latestOption, toVnInput } from '@/lib/tentative';
import { cn, groupDigits } from '@/lib/utils';
import { addWaitlist, availability, createOverbook, createReservation, sisterAvailability, type SisterAvailability } from '../actions';
import { lookupGuests } from '../../guests/actions';
import { GuestFlags } from '../../guests/ui';
import type { ScannedId } from '@lc/shared';
import { IdScanButton } from '@/components/pms/id-scan';
import { quote, restrictionCheck, type RestrictionWarning } from '../../rates/actions';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { useUnsavedChanges } from '@/components/pms/unsaved';
import { TimeInput, DateTimeInput } from '@/components/pms/time-input';

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const nightsOf = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));

type Picked = { roomId: string; number: string; typeId: string; typeName: string; rate: string; internal?: boolean };

export function NewReservationForm({ propertyId, businessDate, walkIn, catalog, plans = [], owners = [], initial }: { propertyId: string; businessDate: string; walkIn: boolean; catalog: BookingCatalog; plans?: RatePlan[]; owners?: { id: string; ownerName: string; roomNumbers: string[] }[]; initial: { checkIn: string; checkOut?: string; roomId?: string } }) {
  const router = useRouter();
  const sources = catalog.sources.filter((s) => s.isActive);
  const [stay, setStay] = useState({ checkIn: initial.checkIn, checkOut: initial.checkOut ?? addDays(initial.checkIn, 1) });
  const [channel, setChannel] = useState(walkIn ? 'Walk-in' : sources[0]?.name ?? 'DIRECT');
  const [segment, setSegment] = useState('');
  // Trạng thái khi tạo: Chờ xác nhận (giữ phòng đến hạn giữ chỗ, có lý do) hoặc Đã xác nhận.
  // Mặc định theo nguồn: OTA / đại lý (đã bảo đảm) = Đã xác nhận; điện thoại, email, trực tiếp… = Chờ xác nhận. Lễ tân đổi được.
  const [statusPick, setStatusPick] = useState<'' | 'TENTATIVE' | 'CONFIRMED'>('');
  const [optionAt, setOptionAt] = useState('');
  const [tentReason, setTentReason] = useState(TENTATIVE_REASONS[0]);
  const [guest, setGuest] = useState({ fullName: '', phone: '', email: '', nationality: '' });
  const [known, setKnown] = useState<GuestRow | null>(null);
  const [matches, setMatches] = useState<GuestRow[] | null>(null);
  const [searching, startSearch] = useTransition();
  const findGuest = () => startSearch(async () => setMatches(await lookupGuests(guest.phone.trim() || guest.fullName.trim())));
  // Quét CCCD / hộ chiếu: điền họ tên, quốc tịch, giữ số giấy tờ để lưu hồ sơ; tìm luôn khách cũ cùng số giấy tờ
  const [doc, setDoc] = useState<ScannedId | null>(null);
  const onScan = (x: ScannedId) => {
    setDoc(x);
    setKnown(null);
    setGuest((g) => ({ ...g, fullName: x.fullName || g.fullName, nationality: x.nationality || g.nationality }));
    startSearch(async () => {
      const found = await lookupGuests(x.idNumber);
      if (found.length === 1) { setKnown(found[0]); setMatches(null); } else setMatches(found.length ? found : await lookupGuests(x.fullName));
    });
  };
  const docBody = doc ? { idType: doc.idType, idNumber: doc.idNumber, ...(doc.dateOfBirth ? { dateOfBirth: doc.dateOfBirth } : {}), ...(doc.gender ? { gender: doc.gender } : {}) } : {};
  const [pax, setPax] = useState({ adults: 2, children: 0 });
  const [note, setNote] = useState('');
  const [special, setSpecial] = useState('');
  const [trip, setTrip] = useState({ eta: '', arrivalFlight: '', pickup: false, etd: '', departureFlight: '', dropoff: false });
  const [avail, setAvail] = useState<Availability | null>(null);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [planId, setPlanId] = useState('');
  // Phase 33: mã khuyến mãi (chỉ áp cho giá theo mã giá); Phase 34: tiền tệ gốc của đặt phòng OTA
  const [promo, setPromo] = useState('');
  const promoKey = promo.split(/[\s,]+/).map((c) => c.trim().toUpperCase()).filter(Boolean).join(',');
  const [fx, setFx] = useState({ currency: '', amount: '', rate: '' });
  // Ăn sáng bắt buộc chọn rõ: theo mã giá thì tự điền, lễ tân vẫn sửa được
  const [meal, setMeal] = useState<MealPlan | ''>('');
  const [quotes, setQuotes] = useState<Record<string, RateQuote | string>>({});
  const [noPost, setNoPost] = useState(false);
  // Nội bộ / Khách mời: giá 0, không tính phòng bán; bắt buộc khi chọn phòng loại Nội bộ (quyền FO.RES.HOUSE_USE)
  const can = useCan();
  const ask = useConfirm();
  const canOverbook = can('FO.RES.OVERBOOK', propertyId);
  const canHouseUse = can('FO.RES.HOUSE_USE', propertyId);
  const [houseUse, setHouseUse] = useState(false);
  // Phase 41: chủ sở hữu tự ở (đặt phòng Nội bộ gắn hợp đồng; hệ thống kiểm ngày cấm và số đêm miễn phí)
  const [ownerContractId, setOwnerContractId] = useState('');
  const [err, setErr] = useState('');
  /** Phase 117: kênh OTA đang đóng / hạn chế vì công suất cao: nhận đặt phòng đã bán trước khi đóng thì ghi lý do */
  const [closureReason, setClosureReason] = useState('');
  const channelClosed = /đang đóng \/ hạn chế/.test(err) || closureReason.length > 0;
  const [floorReason, setFloorReason] = useState('');
  const [restrictReason, setRestrictReason] = useState('');
  const [sister, setSister] = useState<SisterAvailability | null>(null);
  const [pending, start] = useTransition();
  const nights = nightsOf(stay.checkIn, stay.checkOut);
  const defaultSegment = sources.find((s) => s.name === channel)?.defaultSegment ?? '';
  const sourceKind = sources.find((s) => s.name === channel)?.kind;
  const tentative = !walkIn && !houseUse && (statusPick || (sourceKind === 'OTA' || sourceKind === 'AGENT' ? 'CONFIRMED' : 'TENTATIVE')) === 'TENTATIVE';
  const optionDefault = toVnInput(defaultOption(stay.checkIn));
  const optionValue = optionAt || optionDefault;
  const optionMax = toVnInput(latestOption(stay.checkIn));
  const optionBad = tentative && (optionValue > optionMax || Date.parse(fromVnInput(optionValue)) <= Date.now() + 60_000);

  const search = (preselect?: string) =>
    start(async () => {
      setErr('');
      const r = await availability(propertyId, stay.checkIn, stay.checkOut);
      if (r.error || !r.data) return setErr(r.error ?? 'Không tải được phòng trống');
      setAvail(r.data);
      setSister(null);
      // giữ các phòng đã chọn nếu vẫn còn trống
      const free = new Set(r.data.roomTypes.flatMap((t) => t.rooms.map((x) => x.id)));
      setPicked((p) => {
        const kept = p.filter((x) => free.has(x.roomId));
        if (preselect && free.has(preselect) && !kept.some((x) => x.roomId === preselect)) {
          const t = r.data!.roomTypes.find((t) => t.rooms.some((x) => x.id === preselect))!;
          kept.push({ roomId: preselect, number: t.rooms.find((x) => x.id === preselect)!.number, typeId: t.id, typeName: t.name, rate: t.baseRate, internal: t.houseUse });
        }
        return kept;
      });
    });
  useEffect(() => {
    if (initial.roomId || walkIn) search(initial.roomId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (t: Availability['roomTypes'][number], room: { id: string; number: string }) =>
    setPicked((p) => {
      if (p.some((x) => x.roomId === room.id)) return p.filter((x) => x.roomId !== room.id);
      if (t.houseUse) { setHouseUse(true); setPlanId(''); }
      return [...p, { roomId: room.id, number: room.number, typeId: t.id, typeName: t.name, rate: t.baseRate, internal: t.houseUse }];
    });
  const internalPicked = picked.some((x) => x.internal);
  // mã giá: giá từng đêm theo mùa của từng hạng phòng đã chọn
  const typeKey = [...new Set(picked.map((x) => x.typeId))].sort().join(',');
  useEffect(() => {
    if (!planId || !typeKey || nights < 1) return setQuotes({});
    let stop = false;
    Promise.all(typeKey.split(',').map(async (t) => {
      const r = await quote(propertyId, { ratePlanId: planId, roomTypeId: t, checkIn: stay.checkIn, checkOut: stay.checkOut, promo: promoKey || undefined });
      return [t, r.data ?? r.error ?? 'Lỗi báo giá'] as const;
    })).then((rows) => !stop && setQuotes(Object.fromEntries(rows)));
    return () => { stop = true; };
  }, [planId, typeKey, stay.checkIn, stay.checkOut, nights, propertyId, promoKey]);
  // giới hạn bán (ngừng bán, CTA/CTD, số đêm tối thiểu…): chỉ cảnh báo, lễ tân vẫn được tạo
  const [limits, setLimits] = useState<RestrictionWarning[]>([]);
  useEffect(() => {
    if (!typeKey || nights < 1) return setLimits([]);
    let stop = false;
    Promise.all(typeKey.split(',').map(async (t) => {
      const r = await restrictionCheck(propertyId, { roomTypeId: t, checkIn: stay.checkIn, checkOut: stay.checkOut });
      const name = picked.find((x) => x.typeId === t)?.typeName ?? '';
      return (r.data?.warnings ?? []).map((w) => ({ ...w, message: `${name}: ${w.message}` }));
    })).then((rows) => !stop && setLimits(rows.flat()));
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeKey, stay.checkIn, stay.checkOut, nights, propertyId]);
  const planQuote = (typeId: string) => { const q = quotes[typeId]; return q && typeof q !== 'string' ? q : null; };
  const quoteErr = planId ? Object.values(quotes).find((q) => typeof q === 'string') as string | undefined : undefined;
  const total = useMemo(
    () => houseUse ? 0n : (planId
      ? picked.reduce((a, x) => a + BigInt(planQuote(x.typeId)?.total ?? '0'), 0n)
      : picked.reduce((a, x) => a + (/^\d+$/.test(x.rate) ? BigInt(x.rate) : 0n), 0n) * BigInt(nights)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picked, nights, planId, quotes, houseUse],
  );
  const stale = avail && (avail.from !== stay.checkIn || avail.to !== stay.checkOut);
  const ready = !!meal && guest.fullName.trim().length >= 2 && picked.length > 0 && nights > 0 && !stale && (!internalPicked || houseUse) && (houseUse || (planId ? picked.every((x) => planQuote(x.typeId)) : picked.every((x) => /^\d+$/.test(x.rate))));

  // Phase 36: có thông tin đã nhập mà chưa tạo đặt phòng thì hỏi lại trước khi rời màn hình / đóng tab
  useUnsavedChanges(guest.fullName.trim().length > 0 || guest.phone.trim().length > 0 || picked.length > 0 || note.trim().length > 0 || special.trim().length > 0, walkIn ? 'Khách vãng lai' : 'Đặt phòng mới');

  const submit = async () => {
    let houseUseReason: string | undefined;
    if (houseUse) {
      const ok = await ask({ action: 'fo.house_use', subject: `${picked.map((x) => x.number).join(', ')} · ${guest.fullName.trim()}`, details: ['Giá 0, không tính vào phòng bán, công suất, ADR. Ghi rõ ai ở và vì sao.'], confirmLabel: 'Tạo đặt phòng Nội bộ', danger: false });
      if (!ok) return;
      houseUseReason = ok.reason;
    }
    start(async () => {
      setErr('');
      const g = Object.fromEntries(Object.entries(guest).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
      const r = await createReservation({
        propertyId, guest: { ...g, ...docBody }, ...(known ? { guestId: known.id } : {}), checkIn: stay.checkIn, checkOut: stay.checkOut, channel, segment: segment || undefined,
        adults: pax.adults, children: pax.children, note: note.trim() || undefined, specialRequest: special.trim() || undefined, walkIn: walkIn || undefined,
        rooms: picked.map((x) => (houseUse ? { roomId: x.roomId, ratePerNight: '0' } : planId ? { roomId: x.roomId } : { roomId: x.roomId, ratePerNight: x.rate })),
        ratePlanId: (!houseUse && planId) || undefined, mealPlan: meal || undefined, noPost: noPost || undefined,
        ...(houseUse ? { houseUse: true, houseUseReason, ...(ownerContractId ? { ownerContractId } : {}) } : {}),
        ...(floorReason.trim() ? { rateFloorReason: floorReason.trim() } : {}),
        ...(!houseUse && limits.length > 0 && restrictReason.trim() ? { restrictionOverrideReason: restrictReason.trim() } : {}),
        ...(!houseUse && planId && promoKey ? { promoCodes: promoKey.split(',') } : {}),
        ...(fx.currency && fx.amount ? { sourceCurrency: fx.currency, sourceAmount: fx.amount, ...(fx.rate ? { sourceExchangeRate: fx.rate } : {}) } : {}),
        ...tripBody(),
        ...(closureReason.trim() ? { channelClosureReason: closureReason.trim() } : {}),
        ...(tentative ? { tentative: true, optionUntil: fromVnInput(optionValue), tentativeReason: tentReason.trim() || undefined } : {}),
      });
      if (r.error || !r.data) return setErr(r.error ?? 'Không tạo được đặt phòng');
      router.push(`/reservations/${r.data.id}?created=1`);
    });
  };
  const tripBody = () => ({
    eta: trip.eta || undefined, etd: trip.etd || undefined, arrivalFlight: trip.arrivalFlight.trim() || undefined, departureFlight: trip.departureFlight.trim() || undefined,
    pickup: trip.pickup || undefined, dropoff: trip.dropoff || undefined,
  });

  /** Hạng phòng đã hết: nhận đặt phòng bán vượt theo hạng (trong giới hạn quản lý đặt), chưa xếp phòng. */
  const overbook = async (roomTypeId: string, baseRate: string) => {
    setErr('');
    if (guest.fullName.trim().length < 2) return setErr('Nhập họ tên khách trước khi nhận bán vượt');
    const ok = await ask({ action: 'fo.overbook', subject: guest.fullName.trim(), details: [`${fmtDate(stay.checkIn)} → ${fmtDate(stay.checkOut)}, 1 phòng`, 'Chưa xếp phòng: xếp trước ngày đến, hết phòng thật thì chuyển khách'] });
    if (!ok) return;
    start(async () => {
      const g = Object.fromEntries(Object.entries(guest).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
      const r = await createOverbook({
        propertyId, guest: g, checkIn: stay.checkIn, checkOut: stay.checkOut, roomTypeId, rooms: 1, channel, segment: segment || undefined,
        adults: pax.adults, children: pax.children, note: note.trim() || undefined, specialRequest: special.trim() || undefined, ratePerNight: baseRate, reason: ok.reason ?? 'Bán vượt',
        ...(closureReason.trim() ? { channelClosureReason: closureReason.trim() } : {}),
      });
      if (r.error || !r.data) return setErr(r.error ?? 'Không nhận được bán vượt');
      router.push(`/reservations/${r.data.id}?created=1`);
    });
  };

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
              <DateInput className={ui.input} min={businessDate} value={stay.checkIn} disabled={walkIn} onChange={(e) => setStay((s) => ({ checkIn: e.target.value, checkOut: s.checkOut > e.target.value ? s.checkOut : addDays(e.target.value, 1) }))} />
            </label>
            <label className="text-xs text-muted-foreground">Ngày đi
              <DateInput className={ui.input} min={addDays(stay.checkIn, 1)} value={stay.checkOut} onChange={(e) => setStay((s) => ({ ...s, checkOut: e.target.value }))} />
            </label>
            <label className="text-xs text-muted-foreground">Nguồn đặt
              <select className={ui.input} value={channel} onChange={(e) => setChannel(e.target.value)}>
                {sources.map((s) => <option key={s.id} value={s.name}>{codeLabel(s.name)}</option>)}
                {!sources.some((s) => s.name === channel) && <option value={channel}>{codeLabel(channel)}</option>}
              </select>
            </label>
            <label className="text-xs text-muted-foreground">Phân khúc
              <select className={ui.input} value={segment} onChange={(e) => setSegment(e.target.value)}>
                <option value="">{defaultSegment ? `Theo nguồn (${codeLabel(defaultSegment)})` : 'Chưa chọn'}</option>
                {catalog.segments.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.name}>{codeLabel(s.name)}</option>)}
              </select>
            </label>
          </div>
          {plans.length > 0 && (
            <label className="block text-xs text-muted-foreground">Mã giá
              <select className={ui.input} value={planId} disabled={houseUse} onChange={(e) => { setPlanId(e.target.value); const p = plans.find((x) => x.id === e.target.value); if (p) setMeal(p.mealPlan); }}>
                <option value="">Giá công bố (tự nhập giá từng phòng)</option>
                {plans.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name} · {MEAL_PLAN_VI[p.mealPlan]}{!p.refundable ? ' · không hoàn huỷ' : ''}</option>)}
              </select>
            </label>
          )}
          {planId && !houseUse && (
            <label className="block text-xs text-muted-foreground">Mã khuyến mãi
              <input className={ui.input} value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} placeholder="VD: EARLY20 hoặc MEM10, LOYAL" aria-describedby="promo-help" />
              <span id="promo-help" className="mt-1 block">Mã không cộng dồn chỉ dùng một mình. Giá sau khuyến mãi không thấp hơn giá sàn của hạng phòng.</span>
            </label>
          )}
          <details className="rounded-lg border border-border p-2 text-sm" open={!!fx.currency}>
            <summary className="cursor-pointer text-xs text-muted-foreground">Đặt phòng bằng ngoại tệ (OTA báo giá USD…)</summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <label className="block text-xs text-muted-foreground">Tiền tệ gốc
                <select className={ui.input} value={fx.currency} onChange={(e) => setFx({ ...fx, currency: e.target.value })}>
                  <option value="">VND (không khai)</option>
                  {['USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD'].map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className="block text-xs text-muted-foreground">Số tiền gốc
                <input className={ui.input} inputMode="decimal" disabled={!fx.currency} value={fx.amount} onChange={(e) => setFx({ ...fx, amount: e.target.value.replace(/[^\d.]/g, '') })} placeholder="VD: 250.00" />
              </label>
              <label className="block text-xs text-muted-foreground">Tỷ giá OTA
                <input className={ui.input} inputMode="decimal" disabled={!fx.currency} value={fx.rate} onChange={(e) => setFx({ ...fx, rate: e.target.value.replace(/[^\d.]/g, '') })} placeholder="Bỏ trống = tỷ giá ngày" />
              </label>
            </div>
          </details>
          <fieldset className="space-y-1">
            <legend className="text-xs text-muted-foreground">Ăn sáng <span className="text-destructive">*</span></legend>
            <div role="radiogroup" aria-label="Ăn sáng" className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1 sm:grid-cols-4">
              {(Object.keys(MEAL_PLAN_VI) as MealPlan[]).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={meal === m} onClick={() => setMeal(m)}
                  className={cn('min-h-11 rounded-lg px-2 text-sm', meal === m ? 'bg-card font-medium text-foreground shadow-sm ring-1 ring-border' : 'text-muted-foreground hover:text-foreground')}>
                  {MEAL_PLAN_VI[m]}
                </button>
              ))}
            </div>
            {!meal && <p className="text-xs text-warning">Chọn có ăn sáng hay không để nhà hàng có danh sách đúng.</p>}
            {meal && planId && plans.find((p) => p.id === planId)?.mealPlan !== meal && <p className="text-xs text-muted-foreground">Khác mã giá đã chọn: giá phòng không đổi, chỉ đổi danh sách ăn sáng.</p>}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <button className={ui.primary} disabled={pending || nights < 1} onClick={() => search()}>Tìm phòng trống</button>
            <span className="text-sm text-muted-foreground">{nights} đêm</span>
            {stale && <span className="text-xs text-warning">Ngày đã đổi: bấm tìm lại để cập nhật phòng trống.</span>}
          </div>
        </section>

        {avail && (
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-medium">Chọn phòng</h2>
              <button type="button" className={ui.small} disabled={pending || !!stale} onClick={() => start(async () => { const r = await sisterAvailability(propertyId, stay.checkIn, stay.checkOut); if (r.error || !r.data) setErr(r.error ?? ''); else setSister(r.data); })}>Phòng trống cơ sở chị em</button>
            </div>
            {sister && (
              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                <p className="mb-1 text-xs text-muted-foreground">Chỉ để tham khảo khi cơ sở mình hết phòng. Đặt phòng ở cơ sở khác cần người có quyền tại cơ sở đó.</p>
                {sister.properties.length === 0 ? <p>Không có cơ sở chị em đang hoạt động.</p> : (
                  <ul className="space-y-1">
                    {sister.properties.map((p) => (
                      <li key={p.propertyId}><span className="font-medium">{p.name}</span>: {p.available === 0 ? 'hết phòng' : p.roomTypes.filter((t) => t.available > 0).map((t) => `${t.name} còn ${t.available}`).join(', ')}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {avail.roomTypes.filter((t) => !t.houseUse || canHouseUse).map((t) => (
              <div key={t.id} className="space-y-2 border-t pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{t.name} {t.houseUse && <span className="rounded-full border px-2 py-0.5 text-xs font-normal">Nội bộ, không bán</span>} <span className="text-xs font-normal text-muted-foreground">tối đa {t.maxAdults} NL{t.maxChildren != null && `, ${t.maxChildren} TE`}</span></span>
                  <span className="text-xs text-muted-foreground">còn {t.available}/{t.totalRooms} · từ <Money value={t.baseRate} />/đêm</span>
                </div>
                {t.rooms.length === 0 ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>Hết phòng trong các ngày này.</span>
                    {!walkIn && <button type="button" className={ui.small} disabled={pending || !!stale} onClick={() => waitlist(t.id)}>Đưa vào danh sách chờ</button>}
                    {!walkIn && !t.houseUse && canOverbook && <button type="button" className={ui.small} disabled={pending || !!stale} onClick={() => overbook(t.id, t.baseRate)}>Bán vượt</button>}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {t.rooms.map((r) => {
                      const on = picked.some((x) => x.roomId === r.id);
                      const notClean = walkIn && r.hkStatus !== 'CLEAN' && r.hkStatus !== 'INSPECTED';
                      return (
                        <button key={r.id} type="button" aria-pressed={on} disabled={notClean && !on} title={notClean ? 'Phòng chưa sạch: không giao cho khách vãng lai' : undefined} onClick={() => toggle(t, r)} className={cn('inline-flex h-11 min-w-16 items-center justify-center gap-1 rounded-lg border px-3 text-sm tabular-nums', on ? 'border-primary bg-primary text-primary-foreground' : notClean ? 'cursor-not-allowed border-dashed bg-muted text-muted-foreground line-through' : 'bg-card hover:bg-muted')}>
                          {on && <Check className="size-3.5" />}{r.number}
                          {walkIn && r.hkStatus !== 'CLEAN' && r.hkStatus !== 'INSPECTED' && <span className="sr-only">(chưa sạch)</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
                {walkIn && t.rooms.some((r) => r.hkStatus === 'DIRTY') && <p className="text-xs text-muted-foreground">Phòng chưa sạch (gạch ngang): {t.rooms.filter((r) => r.hkStatus === 'DIRTY').map((r) => r.number).join(', ')}. Chỉ giao phòng sạch cho khách vãng lai.</p>}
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
                <button type="button" className={ui.small} onClick={() => { setKnown(null); setDoc(null); }}>Bỏ chọn</button>
              </div>
            ) : (
              <label className="text-xs text-muted-foreground sm:col-span-2">Họ tên khách đặt
                <span className="flex gap-2">
                  <input name="fullName" className={cn(ui.input, 'flex-1')} value={guest.fullName} onChange={(e) => { setGuest((g) => ({ ...g, fullName: e.target.value })); setMatches(null); }} autoComplete="off" />
                  <button type="button" className={cn(ui.small, 'mt-1 h-11 shrink-0')} disabled={searching || (guest.fullName.trim().length < 2 && guest.phone.trim().length < 4)} onClick={findGuest}>Tìm khách cũ</button>
                </span>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-2">
              <IdScanButton label={doc ? 'Quét lại giấy tờ' : 'Quét CCCD, hộ chiếu'} onResult={onScan} />
              {doc ? (
                <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span className="tabular-nums">{doc.idType === 'CCCD' ? 'CCCD' : doc.idType === 'PASSPORT' ? 'Hộ chiếu' : 'Giấy tờ'} {'•'.repeat(Math.max(0, doc.idNumber.length - 4)) + doc.idNumber.slice(-4)}</span>
                  {doc.dateOfBirth && <span className="tabular-nums">sinh {doc.dateOfBirth.split('-').reverse().join('/')}</span>}
                  {known ? <span className="text-success">đã khớp hồ sơ khách cũ</span> : searching ? <span>đang tìm khách cũ…</span> : <span>lưu vào hồ sơ khách mới</span>}
                  {doc.warnings.length > 0 && <span className="text-warning">{doc.warnings.join('. ')}</span>}
                  <button type="button" className="min-h-11 rounded-md px-2 underline hover:bg-muted" onClick={() => setDoc(null)}>Bỏ số giấy tờ</button>
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">Quét giấy tờ để điền tên, quốc tịch và tìm khách cũ theo số giấy tờ. Ảnh không gửi đi đâu.</span>
              )}
            </div>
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
            <label className="text-xs text-muted-foreground">Điện thoại<input name="phone" className={ui.input} inputMode="tel" value={guest.phone} onChange={(e) => setGuest((g) => ({ ...g, phone: e.target.value }))} /></label>
            <label className="text-xs text-muted-foreground">Email<input name="email" className={ui.input} type="email" value={guest.email} onChange={(e) => setGuest((g) => ({ ...g, email: e.target.value }))} /></label>
            <label className="text-xs text-muted-foreground">Quốc tịch<input name="nationality" className={ui.input} placeholder="VN, KR, RU…" value={guest.nationality} onChange={(e) => setGuest((g) => ({ ...g, nationality: e.target.value.toUpperCase() }))} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-muted-foreground">Người lớn<NumInput name="adults" className={ui.input} type="number" min={1} max={20} value={pax.adults} onChange={(e) => setPax((p) => ({ ...p, adults: Math.max(1, +e.target.value || 1) }))} /></label>
              <label className="text-xs text-muted-foreground">Trẻ em<NumInput name="children" className={ui.input} type="number" min={0} max={20} value={pax.children} onChange={(e) => setPax((p) => ({ ...p, children: Math.max(0, +e.target.value || 0) }))} /></label>
            </div>
            <label className="text-xs text-muted-foreground">Giờ đến dự kiến<TimeInput name="eta" className={ui.input} value={trip.eta} onChange={(e) => setTrip((t) => ({ ...t, eta: e.target.value }))} /></label>
            <label className="text-xs text-muted-foreground">Chuyến bay đến<input name="arrivalFlight" className={ui.input} placeholder="VN1233" value={trip.arrivalFlight} onChange={(e) => setTrip((t) => ({ ...t, arrivalFlight: e.target.value.toUpperCase() }))} /></label>
            <label className="text-xs text-muted-foreground">Giờ đi dự kiến<TimeInput name="etd" className={ui.input} value={trip.etd} onChange={(e) => setTrip((t) => ({ ...t, etd: e.target.value }))} /></label>
            <label className="text-xs text-muted-foreground">Chuyến bay đi<input name="departureFlight" className={ui.input} value={trip.departureFlight} onChange={(e) => setTrip((t) => ({ ...t, departureFlight: e.target.value.toUpperCase() }))} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={trip.pickup} onChange={(e) => setTrip((t) => ({ ...t, pickup: e.target.checked }))} />Đón sân bay</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={trip.dropoff} onChange={(e) => setTrip((t) => ({ ...t, dropoff: e.target.checked }))} />Tiễn sân bay</label>
            <label className="text-xs text-muted-foreground sm:col-span-2">Yêu cầu đặc biệt<input name="specialRequest" className={ui.input} placeholder="Tầng cao, giường phụ, đón sân bay…" value={special} onChange={(e) => setSpecial(e.target.value)} /></label>
            <label className="text-xs text-muted-foreground sm:col-span-2">Ghi chú nội bộ<textarea name="note" className={cn(ui.input, 'h-20 py-2')} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </div>
        </section>
      </div>

      <aside className="h-fit space-y-3 rounded-xl border bg-card p-4 lg:sticky lg:top-4">
        <h2 className="font-medium">Tóm tắt</h2>
        <p className="text-sm text-muted-foreground">{stay.checkIn.split('-').reverse().join('/')} → {stay.checkOut.split('-').reverse().join('/')} · {nights} đêm · {codeLabel(channel)}</p>
        {picked.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa chọn phòng. Bấm “Tìm phòng trống” rồi chọn số phòng.</p>
        ) : (
          <ul className="space-y-2">
            {picked.map((x) => (
              <li key={x.roomId} className="flex items-center gap-2 text-sm">
                <span className="w-12 font-semibold tabular-nums">{x.number}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{x.typeName}</span>
                <label className="sr-only" htmlFor={`rate-${x.roomId}`}>Giá mỗi đêm phòng {x.number}</label>
                {houseUse ? (
                  <span className="w-28 text-right text-xs tabular-nums">0 ₫ · Nội bộ</span>
                ) : planId ? (
                  <span className="w-28 text-right text-xs tabular-nums">{planQuote(x.typeId) ? <>TB {money(BigInt(planQuote(x.typeId)!.average))}/đêm</> : '…'}</span>
                ) : (
                  <input name="ratePerNight" id={`rate-${x.roomId}`} inputMode="numeric" className={cn(ui.input, 'w-28 text-right')} value={groupDigits(x.rate)} onChange={(e) => setPicked((p) => p.map((y) => (y.roomId === x.roomId ? { ...y, rate: e.target.value.replace(/\D/g, '') } : y)))} />
                )}
                <button type="button" aria-label={`Bỏ phòng ${x.number}`} className="rounded p-1 hover:bg-muted" onClick={() => setPicked((p) => p.filter((y) => y.roomId !== x.roomId))}><X className="size-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-baseline justify-between border-t pt-3">
          <span className="text-sm">Tiền phòng</span>
          <span className="text-lg font-semibold">{money(total)} ₫</span>
        </div>
        <p className="text-2xs text-muted-foreground">{planId ? 'Giá từng đêm theo mã giá (theo mùa), đã gồm phí phục vụ 5% và VAT. Gói kèm theo được tách khi kiểm toán đêm.' : 'Giá mỗi đêm đã gồm phí phục vụ 5% và VAT. Sửa giá trực tiếp ở từng phòng.'}</p>
        {quoteErr && <p role="alert" className="text-xs text-destructive">{quoteErr}</p>}
        {limits.length > 0 && (
          <div role="status" className="space-y-1 rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs text-foreground">
            <p className="font-medium">Vi phạm giới hạn bán</p>
            <ul className="list-disc space-y-0.5 pl-4">{limits.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
            {houseUse ? <p>Đặt nội bộ không bị giới hạn bán chặn.</p> : can('FO.RES.RESTRICTION', propertyId) ? (
              <label className="block">Lý do vượt giới hạn (bắt buộc, được ghi nhật ký)
                <input className={ui.input} value={restrictReason} onChange={(e) => setRestrictReason(e.target.value)} placeholder="Ví dụ: khách VIP, GM đồng ý" />
              </label>
            ) : <p>Hệ thống sẽ chặn đặt phòng này. Chọn ngày hoặc hạng phòng khác, hoặc nhờ quản lý tạo.</p>}
          </div>
        )}
        {canHouseUse && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4" checked={houseUse} disabled={internalPicked} onChange={(e) => { setHouseUse(e.target.checked); if (e.target.checked) setPlanId(''); }} />
            <span>Nội bộ / Khách mời: giá 0, không tính phòng bán{internalPicked && <span className="block text-xs text-muted-foreground">Bắt buộc vì đã chọn phòng loại Nội bộ.</span>}</span>
          </label>
        )}
        {houseUse && owners.length > 0 && (
          <label className="block text-xs text-muted-foreground">Chủ sở hữu tự ở (nếu có)
            <select className={ui.input} value={ownerContractId} onChange={(e) => setOwnerContractId(e.target.value)}>
              <option value="">Không phải chủ sở hữu</option>
              {owners.map((o) => <option key={o.id} value={o.id}>{o.ownerName}{o.roomNumbers.length ? ` (${o.roomNumbers.join(', ')})` : ''}</option>)}
            </select>
          </label>
        )}
        {!walkIn && !houseUse && (
          <fieldset className="space-y-2 rounded-lg border p-2">
            <legend className="px-1 text-xs text-muted-foreground">Trạng thái đặt phòng</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {(['TENTATIVE', 'CONFIRMED'] as const).map((k) => (
                <label key={k} className={cn('flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-2 text-sm', (tentative ? 'TENTATIVE' : 'CONFIRMED') === k ? 'border-primary bg-primary/10 font-medium' : 'text-muted-foreground')}>
                  <input type="radio" name="resStatus" className="sr-only" checked={(tentative ? 'TENTATIVE' : 'CONFIRMED') === k} onChange={() => setStatusPick(k)} />
                  {k === 'TENTATIVE' ? 'Chờ xác nhận' : 'Đã xác nhận'}
                </label>
              ))}
            </div>
            {tentative ? (
              <>
                <label className="block text-xs text-muted-foreground">Giữ chỗ đến (giờ Việt Nam)
                  <DateTimeInput aria-label="Giữ chỗ đến" className={ui.input} value={optionValue} max={optionMax} onChange={setOptionAt} />
                </label>
                <label className="block text-xs text-muted-foreground">Lý do chờ
                  <input className={ui.input} list="tentative-reasons-new" value={tentReason} maxLength={200} onChange={(e) => setTentReason(e.target.value)} />
                </label>
                <datalist id="tentative-reasons-new">{TENTATIVE_REASONS.map((x) => <option key={x} value={x} />)}</datalist>
                <p className="text-2xs text-muted-foreground">Phòng được giữ như đặt thật. Nhận cọc thì tự xác nhận; quá hạn chưa xác nhận thì báo đỏ để lễ tân xác nhận hoặc huỷ. Chưa nhận phòng được khi chưa xác nhận.</p>
                {optionBad && <p className="text-2xs text-destructive">Hạn giữ phải sau bây giờ và không muộn hơn 23:59 ngày đến.</p>}
              </>
            ) : (
              <p className="text-2xs text-muted-foreground">{sourceKind === 'OTA' || sourceKind === 'AGENT' ? 'Đặt qua OTA / đại lý đã được bảo đảm nên mặc định Đã xác nhận.' : 'Đặt phòng được xác nhận ngay.'}</p>
            )}
          </fieldset>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={noPost} onChange={(e) => setNoPost(e.target.checked)} />Không cho ghi nợ nhà hàng, spa vào phòng</label>
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        {channelClosed && (
          <label className="block text-xs text-muted-foreground">Lý do nhận từ kênh đang đóng (vd OTA đã bán trước khi đóng trên kênh)
            <input className={ui.input} value={closureReason} maxLength={300} onChange={(e) => setClosureReason(e.target.value)} placeholder="Ít nhất 5 ký tự, rồi bấm tạo lại" />
          </label>
        )}
        {(/giá sàn/.test(err) || floorReason) && can('FO.RES.RATE.FLOOR', propertyId) && (
          <label className="block text-xs text-muted-foreground">Lý do duyệt giá dưới sàn (ít nhất 10 ký tự)
            <input className={ui.input} value={floorReason} onChange={(e) => setFloorReason(e.target.value)} placeholder="Ví dụ: khách quen, GM đồng ý" />
          </label>
        )}
        <button className={cn(ui.primary, 'w-full')} disabled={!ready || pending || optionBad} onClick={submit}>{walkIn ? 'Tạo và nhận phòng' : tentative ? 'Tạo đặt phòng chờ xác nhận' : 'Tạo đặt phòng'}</button>
        {!ready && <p className="text-2xs text-muted-foreground">Cần chọn ăn sáng, họ tên khách và ít nhất một phòng.</p>}
      </aside>
    </div>
  );
}
