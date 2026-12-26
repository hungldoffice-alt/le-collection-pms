'use client';
import { fmtDate, codeLabel } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { NumInput } from '@/components/ui/num-input';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, UserRound, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { MEAL_PLAN_VI, type Availability, type BookingCatalog, type GuestRow, type MealPlan, type RatePlan, type RateQuote } from '@/lib/api';
import { Money } from '@/components/pms/layout';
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
import { GuardButton } from '@/components/pms/guard-button';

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

  // Phòng trống tự tải lại khi đổi ngày (không cần bấm tìm); lượt tải cũ về muộn thì bỏ
  const [loadingRooms, startRooms] = useTransition();
  const searchSeq = useRef(0);
  const preselect = useRef(initial.roomId);
  const search = (preselect?: string) =>
    startRooms(async () => {
      const seq = ++searchSeq.current;
      const r = await availability(propertyId, stay.checkIn, stay.checkOut);
      if (seq !== searchSeq.current) return;
      if (r.error || !r.data) return setErr(r.error ?? 'Không tải được phòng trống');
      setErr('');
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
    if (nightsOf(stay.checkIn, stay.checkOut) < 1) return;
    const t = window.setTimeout(() => search(preselect.current), 200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stay.checkIn, stay.checkOut]);
  // Khách cũ trùng số điện thoại: tự tìm khi gõ đủ số, gợi ý dùng lại hồ sơ
  useEffect(() => {
    const phone = guest.phone.replace(/\D/g, '');
    if (known || phone.length < 9) return;
    const t = window.setTimeout(() => startSearch(async () => setMatches(await lookupGuests(guest.phone.trim()))), 500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guest.phone, known]);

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
  // giới hạn bán (ngừng bán, CTA/CTD, số đêm tối thiểu…, phòng đang giữ cho đối tác / đoàn): quản lý duyệt kèm lý do
  const [limits, setLimits] = useState<RestrictionWarning[]>([]);
  useEffect(() => {
    if (!typeKey || nights < 1) return setLimits([]);
    let stop = false;
    Promise.all(typeKey.split(',').map(async (t) => {
      const r = await restrictionCheck(propertyId, { roomTypeId: t, checkIn: stay.checkIn, checkOut: stay.checkOut, rooms: String(Math.max(1, picked.filter((x) => x.typeId === t).length)) });
      const name = picked.find((x) => x.typeId === t)?.typeName ?? '';
      return (r.data?.warnings ?? []).map((w) => ({ ...w, message: `${name}: ${w.message}` }));
    })).then((rows) => !stop && setLimits(rows.flat()));
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeKey, picked.length, stay.checkIn, stay.checkOut, nights, propertyId]);
  const planQuote = (typeId: string) => { const q = quotes[typeId]; return q && typeof q !== 'string' ? q : null; };
  const quoteErr = planId ? Object.values(quotes).find((q) => typeof q === 'string') as string | undefined : undefined;
  const total = useMemo(
    () => houseUse ? 0n : (planId
      ? picked.reduce((a, x) => a + BigInt(planQuote(x.typeId)?.total ?? '0'), 0n)
      : picked.reduce((a, x) => a + (/^\d+$/.test(x.rate) ? BigInt(x.rate) : 0n), 0n) * BigInt(nights)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picked, nights, planId, quotes, houseUse],
  );
  const stale = !!avail && (avail.from !== stay.checkIn || avail.to !== stay.checkOut);
  // Điện thoại đi từng bước (1 ngày và phòng, 2 khách, 3 xác nhận); máy tính hiện cả ba thẻ
  const [step, setStep] = useState(1);
  const [hint, setHint] = useState('');
  /** Ô còn thiếu đầu tiên: nút tạo luôn bấm được, bấm thì cuộn tới ô này và nói rõ cần điền gì */
  const missing = (upTo = 3): { step: number; id: string; text: string } | null => {
    if (nights < 1) return { step: 1, id: 'f-checkout', text: 'Ngày đi phải sau ngày đến.' };
    if (!meal) return { step: 1, id: 'f-meal', text: 'Chọn có ăn sáng hay không.' };
    if (!avail || stale || loadingRooms) return { step: 1, id: 'f-rooms', text: 'Đang tải phòng trống, đợi giây lát rồi bấm lại.' };
    if (picked.length === 0) return { step: 1, id: 'f-rooms', text: 'Chọn ít nhất một phòng.' };
    if (!houseUse && internalPicked) return { step: 3, id: 'f-house', text: 'Phòng loại Nội bộ chỉ đặt được dạng Nội bộ, Khách mời.' };
    if (!houseUse && !planId) { const bad = picked.find((x) => !/^\d+$/.test(x.rate)); if (bad) return { step: 1, id: `rate-${bad.roomId}`, text: `Nhập giá mỗi đêm cho phòng ${bad.number}.` }; }
    if (!houseUse && planId && !picked.every((x) => planQuote(x.typeId))) return { step: 1, id: 'f-plan', text: quoteErr ?? 'Đang tính giá theo mã giá, đợi giây lát rồi bấm lại.' };
    if (upTo < 2) return null;
    if (guest.fullName.trim().length < 2) return { step: 2, id: 'f-name', text: 'Nhập họ tên khách đặt.' };
    if (upTo < 3) return null;
    if (optionBad) return { step: 3, id: 'f-option', text: 'Hạn giữ phải sau bây giờ và không muộn hơn 23:59 ngày đến.' };
    return null;
  };
  const point = (m: { step: number; id: string; text: string }) => {
    setHint(m.text);
    setStep(m.step);
    window.setTimeout(() => {
      const el = document.getElementById(m.id);
      el?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      (el?.matches('input,select,textarea,button') ? el : el?.querySelector<HTMLElement>('input,select,button'))?.focus({ preventScroll: true });
    }, 50);
  };

  // Phase 36: có thông tin đã nhập mà chưa tạo đặt phòng thì hỏi lại trước khi rời màn hình / đóng tab
  useUnsavedChanges(guest.fullName.trim().length > 0 || guest.phone.trim().length > 0 || picked.length > 0 || note.trim().length > 0 || special.trim().length > 0, walkIn ? 'Khách vãng lai' : 'Đặt phòng mới');

  const submit = async () => {
    const m = missing();
    if (m) return point(m);
    setHint('');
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

  const cta = walkIn ? 'Tạo và nhận phòng' : tentative ? 'Giữ phòng' : 'Tạo đặt phòng';
  const label = 'block text-xs text-muted-foreground';
  const card = (n: number) => cn('space-y-4 rounded-xl border bg-card p-4 sm:block', step !== n && 'hidden');
  const Num = ({ n }: { n: number }) => <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{n}</span>;
  const STEPS = ['Ngày, phòng', 'Khách', 'Xác nhận'];
  const next = () => {
    const m = missing(step);
    if (m) return point(m);
    setHint('');
    setStep(step + 1);
    window.scrollTo({ top: 0 });
  };
  const pickGuest = (m: GuestRow) => { setKnown(m); setGuest((g) => ({ ...g, fullName: m.fullName, nationality: g.nationality || (m.nationality ?? '') })); setMatches(null); };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-4">
        {/* Điện thoại: ba bước, bấm số để quay lại bước trước */}
        <ol className="flex items-center gap-2 text-sm sm:hidden">
          {STEPS.map((t, i) => (
            <li key={t} className={cn('flex items-center gap-2', i > 0 && 'min-w-0 flex-1 before:h-px before:flex-1 before:bg-border')}>
              <button type="button" aria-current={step === i + 1 ? 'step' : undefined} onClick={() => { if (i + 1 < step) setStep(i + 1); else if (i + 1 > step) next(); }} className="group flex min-h-11 items-center gap-1.5">
                <span className={cn('grid size-7 shrink-0 place-items-center rounded-full border text-sm font-bold', step === i + 1 ? 'border-primary bg-primary text-primary-foreground' : 'border-primary text-primary')}>{i + 1}</span>
                <span className={cn('whitespace-nowrap', step === i + 1 ? 'font-semibold text-primary' : 'text-muted-foreground')}>{t}</span>
              </button>
            </li>
          ))}
        </ol>

        <section className={card(1)} aria-labelledby="s1">
          <div className="flex items-center gap-3">
            <Num n={1} /><h2 id="s1" className="flex-1 text-base font-semibold">Ngày và phòng</h2>
            {picked.length > 0 && <Badge variant="success">Đã chọn {picked.map((x) => x.number).join(', ')}</Badge>}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <label className={label}>Ngày đến
              <DateInput className={ui.input} min={businessDate} value={stay.checkIn} disabled={walkIn} onChange={(e) => { preselect.current = undefined; setStay((s) => ({ checkIn: e.target.value, checkOut: s.checkOut > e.target.value ? s.checkOut : addDays(e.target.value, 1) })); }} />
            </label>
            <label className={label}>Ngày đi
              <DateInput id="f-checkout" className={ui.input} min={addDays(stay.checkIn, 1)} value={stay.checkOut} onChange={(e) => { preselect.current = undefined; setStay((s) => ({ ...s, checkOut: e.target.value })); }} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className={label}>Người lớn<NumInput name="adults" className={ui.input} type="number" min={1} max={20} value={pax.adults} onChange={(e) => setPax((p) => ({ ...p, adults: Math.max(1, +e.target.value || 1) }))} /></label>
              <label className={label}>Trẻ em<NumInput name="children" className={ui.input} type="number" min={0} max={20} value={pax.children} onChange={(e) => setPax((p) => ({ ...p, children: Math.max(0, +e.target.value || 0) }))} /></label>
            </div>
            <label className={label}>Nguồn đặt
              <select className={ui.input} value={channel} onChange={(e) => setChannel(e.target.value)}>
                {sources.map((s) => <option key={s.id} value={s.name}>{codeLabel(s.name)}</option>)}
                {!sources.some((s) => s.name === channel) && <option value={channel}>{codeLabel(channel)}</option>}
              </select>
            </label>
            {plans.length > 0 && (
              <label className={cn(label, 'col-span-2')}>Mã giá
                <select id="f-plan" className={ui.input} value={planId} disabled={houseUse} onChange={(e) => { setPlanId(e.target.value); const p = plans.find((x) => x.id === e.target.value); if (p) setMeal(p.mealPlan); }}>
                  <option value="">Giá công bố (tự nhập giá từng phòng)</option>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name} · {MEAL_PLAN_VI[p.mealPlan]}{!p.refundable ? ' · không hoàn huỷ' : ''}</option>)}
                </select>
              </label>
            )}
            <label className={cn(label, 'col-span-2')}>Phân khúc
              <select className={ui.input} value={segment} onChange={(e) => setSegment(e.target.value)}>
                <option value="">{defaultSegment ? `Theo nguồn (${codeLabel(defaultSegment)})` : 'Chưa chọn'}</option>
                {catalog.segments.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.name}>{codeLabel(s.name)}</option>)}
              </select>
            </label>
          </div>
          {planId && !houseUse && (
            <label className={label}>Mã khuyến mãi
              <input className={ui.input} value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} placeholder="VD: EARLY20 hoặc MEM10, LOYAL" aria-describedby="promo-help" />
              <span id="promo-help" className="mt-1 block">Mã không cộng dồn chỉ dùng một mình. Giá sau khuyến mãi không thấp hơn giá sàn của hạng phòng.</span>
            </label>
          )}
          <fieldset id="f-meal" className="scroll-mt-24 space-y-1">
            <legend className="text-xs text-muted-foreground">Ăn sáng (bắt buộc chọn)</legend>
            <div role="radiogroup" aria-label="Ăn sáng" className={cn(ui.seg, 'grid grid-cols-2 md:grid-cols-4', hint && !meal && 'ring-2 ring-destructive')}>
              {(Object.keys(MEAL_PLAN_VI) as MealPlan[]).map((m) => <button key={m} type="button" role="radio" aria-checked={meal === m} onClick={() => { setMeal(m); setHint(''); }} className={ui.segItem}>{MEAL_PLAN_VI[m]}</button>)}
            </div>
            {!meal && <p className="text-xs text-muted-foreground">Chọn có ăn sáng hay không để nhà hàng có danh sách đúng.</p>}
            {meal && planId && plans.find((p) => p.id === planId)?.mealPlan !== meal && <p className="text-xs text-muted-foreground">Khác mã giá đã chọn: giá phòng không đổi, chỉ đổi danh sách ăn sáng.</p>}
          </fieldset>

          <div id="f-rooms" className={cn('scroll-mt-24', (loadingRooms || stale) && 'opacity-60')} aria-busy={loadingRooms || stale}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
              <h3 className="text-sm font-semibold">{nights < 1 ? 'Chọn ngày đi sau ngày đến để xem phòng trống' : `Phòng trống từ ${fmtDate(stay.checkIn)} đến ${fmtDate(stay.checkOut)}, ${nights} đêm`}</h3>
              {avail && !walkIn && <button type="button" className={ui.link} disabled={pending || stale} onClick={() => start(async () => { const r = await sisterAvailability(propertyId, stay.checkIn, stay.checkOut); if (r.error || !r.data) setErr(r.error ?? ''); else setSister(r.data); })}>Phòng trống cơ sở khác</button>}
            </div>
            {sister && (
              <div className="mt-2 rounded-lg bg-muted p-3 text-sm">
                <p className="mb-1 text-xs text-muted-foreground">Chỉ để tham khảo khi cơ sở mình hết phòng. Đặt phòng ở cơ sở khác cần người có quyền tại cơ sở đó.</p>
                {sister.properties.length === 0 ? <p>Không có cơ sở khác đang hoạt động.</p> : (
                  <ul className="space-y-1">{sister.properties.map((p) => <li key={p.propertyId}><span className="font-medium">{p.name}</span>: {p.available === 0 ? 'hết phòng' : p.roomTypes.filter((t) => t.available > 0).map((t) => `${t.name} còn ${t.available}`).join(', ')}</li>)}</ul>
                )}
              </div>
            )}
            {!avail && nights > 0 && <p className="py-4 text-sm text-muted-foreground" role="status">Đang tải phòng trống…</p>}
            {avail?.roomTypes.filter((t) => !t.houseUse || canHouseUse).map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b py-3 last:border-b-0">
                <div className="min-w-0 flex-1 basis-40">
                  <div className="font-semibold">{t.name} {t.houseUse && <span className="ml-1 rounded-full border px-2 py-0.5 text-xs font-normal">Nội bộ, không bán</span>}</div>
                  <div className="text-xs text-muted-foreground">{t.available > 0 ? `Còn ${t.available} trên ${t.totalRooms} phòng` : 'Hết phòng'}, tối đa {t.maxAdults} người lớn{t.maxChildren != null && `, ${t.maxChildren} trẻ em`}</div>
                </div>
                <div className="text-sm"><b className="tabular-nums">{money(t.baseRate)} ₫</b> <span className="text-xs text-muted-foreground">mỗi đêm</span></div>
                {t.rooms.length === 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {!walkIn && <button type="button" className={ui.small} disabled={pending || stale} onClick={() => waitlist(t.id)}>Đưa vào danh sách chờ</button>}
                    {!walkIn && !t.houseUse && canOverbook && <button type="button" className={ui.small} disabled={pending || stale} onClick={() => overbook(t.id, t.baseRate)}>Bán vượt</button>}
                  </div>
                ) : (
                  <div className="flex basis-full flex-wrap gap-2 md:basis-auto md:justify-end">
                    {t.rooms.map((r) => {
                      const on = picked.some((x) => x.roomId === r.id);
                      const notClean = walkIn && r.hkStatus !== 'CLEAN' && r.hkStatus !== 'INSPECTED';
                      return (
                        <button key={r.id} type="button" aria-pressed={on} disabled={(notClean && !on) || stale} title={notClean ? 'Phòng chưa sạch: không giao cho khách vãng lai' : undefined} onClick={() => { toggle(t, r); setHint(''); }} className={cn('inline-flex h-11 min-w-14 items-center justify-center gap-1 rounded-lg border px-3 text-sm font-semibold tabular-nums transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : notClean ? 'cursor-not-allowed border-dashed bg-muted font-normal text-muted-foreground line-through' : 'border-input bg-card hover:border-primary')}>
                          {on && <Check className="size-3.5" aria-hidden />}{r.number}
                          {notClean && <span className="sr-only">(chưa sạch)</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
                {walkIn && t.rooms.some((r) => r.hkStatus !== 'CLEAN' && r.hkStatus !== 'INSPECTED') && <p className="basis-full text-xs text-muted-foreground">Phòng gạch ngang chưa sạch: chỉ giao phòng sạch cho khách vãng lai.</p>}
              </div>
            ))}
            {avail && avail.roomTypes.length === 0 && <p className="py-4 text-sm text-muted-foreground">Cơ sở chưa có hạng phòng nào.</p>}
          </div>
          <details className="rounded-lg border p-2 text-sm" open={!!fx.currency}>
            <summary className="flex min-h-11 cursor-pointer items-center text-xs text-muted-foreground">Đặt phòng bằng ngoại tệ (OTA báo giá USD…)</summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <label className={label}>Tiền tệ gốc
                <select className={ui.input} value={fx.currency} onChange={(e) => setFx({ ...fx, currency: e.target.value })}>
                  <option value="">VND (không khai)</option>
                  {['USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD'].map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className={label}>Số tiền gốc
                <input className={ui.input} inputMode="decimal" disabled={!fx.currency} value={fx.amount} onChange={(e) => setFx({ ...fx, amount: e.target.value.replace(/[^\d.]/g, '') })} placeholder="VD: 250.00" />
              </label>
              <label className={label}>Tỷ giá OTA
                <input className={ui.input} inputMode="decimal" disabled={!fx.currency} value={fx.rate} onChange={(e) => setFx({ ...fx, rate: e.target.value.replace(/[^\d.]/g, '') })} placeholder="Bỏ trống = tỷ giá ngày" />
              </label>
            </div>
          </details>
        </section>

        <section className={card(2)} aria-labelledby="s2">
          <div className="flex items-center gap-3"><Num n={2} /><h2 id="s2" className="text-base font-semibold">Khách</h2></div>
          <div className="grid gap-3 sm:grid-cols-6">
            {known ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary/10 p-3 text-sm sm:col-span-6">
                <span className="flex flex-wrap items-center gap-2"><UserRound className="size-4 text-primary" aria-hidden />Dùng hồ sơ khách cũ: <span className="font-semibold">{known.fullName}</span><GuestFlags vip={known.vip} blacklisted={known.blacklisted} /><span className="text-xs text-muted-foreground">đã ở {known.stays} lần</span></span>
                <button type="button" className={ui.link} onClick={() => { setKnown(null); setDoc(null); }}>Bỏ chọn</button>
              </div>
            ) : (
              <label className={cn(label, 'sm:col-span-4')}>Họ tên khách đặt
                <input id="f-name" name="fullName" className={cn(ui.input, hint && guest.fullName.trim().length < 2 && step === 2 && 'border-destructive')} value={guest.fullName} onChange={(e) => { setGuest((g) => ({ ...g, fullName: e.target.value })); setHint(''); }} autoComplete="off" />
              </label>
            )}
            <div className={cn('flex items-end', known ? 'sm:col-span-6' : 'sm:col-span-2')}><IdScanButton label={doc ? 'Quét lại giấy tờ' : 'Quét CCCD, hộ chiếu'} onResult={onScan} /></div>
            {doc && (
              <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground sm:col-span-6">
                <span className="tabular-nums">{doc.idType === 'CCCD' ? 'CCCD' : doc.idType === 'PASSPORT' ? 'Hộ chiếu' : 'Giấy tờ'} {'•'.repeat(Math.max(0, doc.idNumber.length - 4)) + doc.idNumber.slice(-4)}</span>
                {doc.dateOfBirth && <span className="tabular-nums">sinh {doc.dateOfBirth.split('-').reverse().join('/')}</span>}
                {known ? <span className="text-success">đã khớp hồ sơ khách cũ</span> : searching ? <span>đang tìm khách cũ…</span> : <span>lưu vào hồ sơ khách mới</span>}
                {doc.warnings.length > 0 && <span className="text-warning">{doc.warnings.join('. ')}</span>}
                <button type="button" className={ui.link} onClick={() => setDoc(null)}>Bỏ số giấy tờ</button>
              </p>
            )}
            <label className={cn(label, 'sm:col-span-2')}>Điện thoại<input name="phone" className={ui.input} inputMode="tel" value={guest.phone} onChange={(e) => { setGuest((g) => ({ ...g, phone: e.target.value })); setMatches(null); }} /></label>
            <label className={cn(label, 'sm:col-span-2')}>Email<input name="email" className={ui.input} type="email" placeholder="Không bắt buộc" value={guest.email} onChange={(e) => setGuest((g) => ({ ...g, email: e.target.value }))} /></label>
            <label className={cn(label, 'sm:col-span-2')}>Quốc tịch<input name="nationality" className={ui.input} placeholder="VN, KR, RU…" value={guest.nationality} onChange={(e) => setGuest((g) => ({ ...g, nationality: e.target.value.toUpperCase() }))} /></label>
            {!known && (
              <div className="space-y-2 sm:col-span-6" aria-live="polite">
                {matches?.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-x-3 rounded-lg bg-primary/10 px-3 py-1 text-sm">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2"><UserRound className="size-4 shrink-0 text-primary" aria-hidden />Có khách cũ: <b>{m.fullName}</b><GuestFlags vip={m.vip} blacklisted={m.blacklisted} /><span className="text-muted-foreground">{[m.phone, `đã ở ${m.stays} lần`].filter(Boolean).join(', ')}</span></span>
                    <button type="button" className={ui.link} onClick={() => pickGuest(m)}>Dùng hồ sơ này</button>
                  </div>
                ))}
                {matches?.length === 0 && <p className="text-xs text-muted-foreground">Không thấy hồ sơ cũ, hệ thống sẽ tạo hồ sơ mới.</p>}
                {!matches && <GuardButton type="button" className={cn(ui.link, '-ml-2')} disabled={searching} blocked={guest.fullName.trim().length < 2 && guest.phone.trim().length < 4 && 'Nhập họ tên (từ 2 ký tự) hoặc số điện thoại (từ 4 số) rồi bấm tìm.'} onClick={findGuest}>{searching ? 'Đang tìm khách cũ…' : 'Tìm khách cũ theo tên hoặc số điện thoại'}</GuardButton>}
              </div>
            )}
            <label className={cn(label, 'sm:col-span-6')}>Yêu cầu đặc biệt<input name="specialRequest" className={ui.input} placeholder="Tầng cao, giường phụ, đón sân bay…" value={special} onChange={(e) => setSpecial(e.target.value)} /></label>
          </div>
          <details className="rounded-lg border p-2 text-sm" open={!!(trip.eta || trip.etd || trip.arrivalFlight || trip.departureFlight || trip.pickup || trip.dropoff || note)}>
            <summary className="flex min-h-9 cursor-pointer items-center text-xs text-muted-foreground">Giờ đến, chuyến bay, đón tiễn sân bay, ghi chú nội bộ</summary>
            <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
              <label className={label}>Giờ đến dự kiến<TimeInput name="eta" className={ui.input} value={trip.eta} onChange={(e) => setTrip((t) => ({ ...t, eta: e.target.value }))} /></label>
              <label className={label}>Chuyến bay đến<input name="arrivalFlight" className={ui.input} placeholder="VN1233" value={trip.arrivalFlight} onChange={(e) => setTrip((t) => ({ ...t, arrivalFlight: e.target.value.toUpperCase() }))} /></label>
              <label className={label}>Giờ đi dự kiến<TimeInput name="etd" className={ui.input} value={trip.etd} onChange={(e) => setTrip((t) => ({ ...t, etd: e.target.value }))} /></label>
              <label className={label}>Chuyến bay đi<input name="departureFlight" className={ui.input} value={trip.departureFlight} onChange={(e) => setTrip((t) => ({ ...t, departureFlight: e.target.value.toUpperCase() }))} /></label>
              <label className="col-span-2 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={trip.pickup} onChange={(e) => setTrip((t) => ({ ...t, pickup: e.target.checked }))} />Đón sân bay</label>
              <label className="col-span-2 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5" checked={trip.dropoff} onChange={(e) => setTrip((t) => ({ ...t, dropoff: e.target.checked }))} />Tiễn sân bay</label>
              <label className={cn(label, 'col-span-2 md:col-span-4')}>Ghi chú nội bộ<textarea name="note" className={cn(ui.input, 'h-20 py-2 lg:h-20')} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            </div>
          </details>
        </section>

        <section className={card(3)} aria-labelledby="s3">
          <div className="flex items-center gap-3"><Num n={3} /><h2 id="s3" className="text-base font-semibold">Xác nhận</h2></div>
          {walkIn ? <p className="text-sm text-muted-foreground">Khách vãng lai: tạo xong là nhận phòng ngay, không qua bước chờ xác nhận.</p> : houseUse ? <p className="text-sm text-muted-foreground">Đặt phòng Nội bộ, Khách mời được xác nhận ngay.</p> : (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Trạng thái</span>
                <div role="radiogroup" aria-label="Trạng thái đặt phòng" className={ui.seg}>
                  {(['TENTATIVE', 'CONFIRMED'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={(tentative ? 'TENTATIVE' : 'CONFIRMED') === k} onClick={() => setStatusPick(k)} className={ui.segItem}>{k === 'TENTATIVE' ? 'Chờ xác nhận' : 'Đã xác nhận'}</button>)}
                </div>
              </div>
              {tentative ? (
                <>
                  <label className={label}>Giữ chỗ đến (giờ Việt Nam)
                    <span id="f-option" className="block scroll-mt-24"><DateTimeInput aria-label="Giữ chỗ đến" className={ui.input} value={optionValue} max={optionMax} onChange={setOptionAt} /></span>
                  </label>
                  <label className={cn(label, 'md:col-span-2')}>Lý do chờ
                    <input className={ui.input} list="tentative-reasons-new" value={tentReason} maxLength={200} onChange={(e) => setTentReason(e.target.value)} />
                  </label>
                  <datalist id="tentative-reasons-new">{TENTATIVE_REASONS.map((x) => <option key={x} value={x} />)}</datalist>
                  {optionBad && <p className="text-xs text-destructive md:col-span-2">Hạn giữ phải sau bây giờ và không muộn hơn 23:59 ngày đến.</p>}
                  <p className="text-xs text-muted-foreground md:col-span-2">Phòng được giữ như đặt thật. Nhận cọc thì tự xác nhận; quá hạn chưa xác nhận thì báo đỏ để lễ tân xác nhận hoặc huỷ. Chưa nhận phòng được khi chưa xác nhận.</p>
                </>
              ) : (
                <p className="self-end text-xs text-muted-foreground">{sourceKind === 'OTA' || sourceKind === 'AGENT' ? 'Đặt qua OTA, đại lý đã được bảo đảm nên mặc định Đã xác nhận.' : 'Đặt phòng được xác nhận ngay.'}</p>
              )}
            </div>
          )}
          <div className="space-y-1 border-t pt-3">
            <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" className="size-5 shrink-0" checked={noPost} onChange={(e) => setNoPost(e.target.checked)} />Không cho ghi nợ nhà hàng, spa vào phòng</label>
            {canHouseUse && (
              <label id="f-house" className="flex min-h-11 scroll-mt-24 items-center gap-2.5 text-sm">
                <input type="checkbox" className="size-5 shrink-0" checked={houseUse} disabled={internalPicked && houseUse} onChange={(e) => { setHouseUse(e.target.checked); if (e.target.checked) setPlanId(''); setHint(''); }} />
                <span>Nội bộ, Khách mời: giá 0, không tính phòng bán{internalPicked && <span className="block text-xs text-muted-foreground">Bắt buộc vì đã chọn phòng loại Nội bộ.</span>}</span>
              </label>
            )}
            {houseUse && owners.length > 0 && (
              <label className={label}>Chủ sở hữu tự ở (nếu có)
                <select className={ui.input} value={ownerContractId} onChange={(e) => setOwnerContractId(e.target.value)}>
                  <option value="">Không phải chủ sở hữu</option>
                  {owners.map((o) => <option key={o.id} value={o.id}>{o.ownerName}{o.roomNumbers.length ? ` (${o.roomNumbers.join(', ')})` : ''}</option>)}
                </select>
              </label>
            )}
          </div>
        </section>
      </div>

      <aside className={cn('h-fit space-y-3 rounded-xl border bg-card p-4 sm:block lg:sticky lg:top-20', step !== 3 && 'hidden')}>
        <h2 className="text-base font-semibold">Tóm tắt</h2>
        <dl className="divide-y text-sm">
          <div className="flex justify-between gap-3 py-2"><dt className="text-muted-foreground">Ngày đến</dt><dd className="tabular-nums">{WD[new Date(`${stay.checkIn}T00:00:00Z`).getUTCDay()]} {fmtDate(stay.checkIn)}</dd></div>
          <div className="flex justify-between gap-3 py-2"><dt className="text-muted-foreground">Ngày đi</dt><dd className="tabular-nums">{nights > 0 ? `${WD[new Date(`${stay.checkOut}T00:00:00Z`).getUTCDay()]} ${fmtDate(stay.checkOut)}` : 'Chưa chọn'}</dd></div>
          <div className="flex justify-between gap-3 py-2"><dt className="text-muted-foreground">Khách</dt><dd className="min-w-0 text-right">{guest.fullName.trim() && <span className="block truncate">{guest.fullName.trim()}</span>}{pax.adults} người lớn{pax.children ? `, ${pax.children} trẻ em` : ''}</dd></div>
          <div className="flex justify-between gap-3 py-2"><dt className="text-muted-foreground">Ăn sáng</dt><dd className={meal ? '' : 'text-warning'}>{meal ? MEAL_PLAN_VI[meal] : 'Chưa chọn'}</dd></div>
          <div className="flex justify-between gap-3 py-2"><dt className="text-muted-foreground">Nguồn</dt><dd>{codeLabel(channel)}</dd></div>
        </dl>
        {picked.length === 0 ? (
          <p className="text-sm text-warning">Chưa chọn phòng.</p>
        ) : (
          <ul className="space-y-2 border-t pt-3">
            {picked.map((x) => (
              <li key={x.roomId} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1"><span className="font-semibold tabular-nums">{x.number}</span> <span className="text-xs text-muted-foreground">{x.typeName}</span></span>
                {houseUse ? (
                  <span className="text-right text-xs tabular-nums">0 ₫, Nội bộ</span>
                ) : planId ? (
                  <span className="text-right text-xs tabular-nums">{planQuote(x.typeId) ? <>trung bình {money(BigInt(planQuote(x.typeId)!.average))} ₫ mỗi đêm</> : '…'}</span>
                ) : (
                  <>
                    <label className="sr-only" htmlFor={`rate-${x.roomId}`}>Giá mỗi đêm phòng {x.number}</label>
                    <input name="ratePerNight" id={`rate-${x.roomId}`} inputMode="numeric" className={cn(ui.input, 'w-28 text-right')} value={groupDigits(x.rate)} onChange={(e) => setPicked((p) => p.map((y) => (y.roomId === x.roomId ? { ...y, rate: e.target.value.replace(/\D/g, '') } : y)))} />
                  </>
                )}
                <button type="button" aria-label={`Bỏ phòng ${x.number}`} className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted lg:size-9" onClick={() => setPicked((p) => p.filter((y) => y.roomId !== x.roomId))}><X className="size-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t pt-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2"><span className="text-sm font-semibold">Tổng tiền phòng</span><span className="whitespace-nowrap text-2xl font-bold tabular-nums">{money(total)} ₫</span></div>
          <p className="mt-1 text-xs text-muted-foreground">{houseUse ? 'Đặt nội bộ, không tính tiền phòng.' : planId ? 'Giá từng đêm theo mã giá, đã gồm phí phục vụ 5% và VAT.' : `${nights} đêm, đã gồm phí phục vụ 5% và VAT. Sửa giá mỗi đêm ở từng phòng.`}</p>
        </div>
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
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        {channelClosed && (
          <label className={label}>Lý do nhận từ kênh đang đóng (vd OTA đã bán trước khi đóng trên kênh)
            <input className={ui.input} value={closureReason} maxLength={300} onChange={(e) => setClosureReason(e.target.value)} placeholder="Ít nhất 5 ký tự, rồi bấm tạo lại" />
          </label>
        )}
        {(/giá sàn/.test(err) || floorReason) && can('FO.RES.RATE.FLOOR', propertyId) && (
          <label className={label}>Lý do duyệt giá dưới sàn (ít nhất 10 ký tự)
            <input className={ui.input} value={floorReason} onChange={(e) => setFloorReason(e.target.value)} placeholder="Ví dụ: khách quen, GM đồng ý" />
          </label>
        )}
        <button className={cn(ui.primary, 'hidden w-full sm:inline-flex')} disabled={pending} onClick={submit}>{pending ? 'Đang tạo…' : cta}</button>
        {hint && <p role="alert" className="hidden text-sm font-medium text-destructive sm:block">Còn thiếu: {hint}</p>}
      </aside>

      {/* Điện thoại: thanh dính đáy có tổng tiền và nút sang bước kế, bước cuối là nút tạo */}
      <div className="fixed inset-x-0 bottom-[calc(var(--lc-bottom-nav)+env(safe-area-inset-bottom))] z-30 space-y-1 border-t bg-card/95 px-4 py-2.5 backdrop-blur sm:hidden">
        {(hint || (err && step !== 3)) && <p role="alert" className="text-xs font-medium text-destructive">{hint ? `Còn thiếu: ${hint}` : err}</p>}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-xs text-muted-foreground">{picked.length ? `Phòng ${picked.map((x) => x.number).join(', ')}, ${nights} đêm` : 'Chưa chọn phòng'}</div>
            <div className="text-lg font-bold tabular-nums">{money(total)} ₫</div>
          </div>
          {step < 3 ? <button className={cn(ui.primary, 'shrink-0')} onClick={next}>Tiếp: {STEPS[step]}</button> : <button className={cn(ui.primary, 'shrink-0')} disabled={pending} onClick={submit}>{pending ? 'Đang tạo…' : cta}</button>}
        </div>
      </div>
    </div>
  );
}

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
