'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { addDays, fmtDate, formatVnd, type ScannedId } from '@lc/shared';
import { useState, useTransition } from 'react';
import { BrandLogo, hasOwnLogo } from '@/components/pms/brand';
import { DateInput } from '@/components/pms/date-input';
import { IdScanButton } from '@/components/pms/id-scan';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { submitPrearrival } from './actions';
import type { PrearrivalView } from './types';
import { TimeInput } from '@/components/pms/time-input';

type Person = { fullName: string; nationality: string; idType: 'CCCD' | 'PASSPORT' | 'OTHER'; idNumber: string; dateOfBirth: string; gender: '' | 'MALE' | 'FEMALE' | 'OTHER' };
type SpaPick = { serviceId: string; date: string; time: string };

const T = {
  vi: {
    title: 'Nhận phòng trước', hello: (n: string) => `Kính chào ${n}`, intro: 'Quý khách khai trước thông tin để nhận phòng nhanh hơn. Lễ tân vẫn xem giấy tờ gốc khi quý khách đến.',
    stay: 'Đặt phòng', people: 'Người lưu trú', person: (i: number) => (i === 0 ? 'Khách chính' : `Người thứ ${i + 1}`), add: 'Thêm người', remove: 'Bỏ', scan: 'Quét CCCD / hộ chiếu',
    name: 'Họ tên như trên giấy tờ', nat: 'Quốc tịch (mã 2 chữ: VN, US, KR…)', idType: 'Loại giấy tờ', idNo: 'Số giấy tờ', dob: 'Ngày sinh', sex: 'Giới tính',
    types: { CCCD: 'CCCD / định danh', PASSPORT: 'Hộ chiếu', OTHER: 'Khác (giấy khai sinh…)' }, sexes: { '': '—', MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' },
    arrival: 'Giờ đến và đưa đón', eta: 'Giờ đến dự kiến', flight: 'Số hiệu chuyến bay (nếu có)', pickup: 'Tôi cần xe đón sân bay (lễ tân báo giá và xác nhận)',
    spa: 'Đặt trước spa', spaHint: 'Spa xác nhận lại lịch qua tin nhắn.', spaAdd: 'Thêm lịch spa', min: 'phút',
    note: 'Ghi chú cho khách sạn', consent: 'Tôi đồng ý để khách sạn dùng thông tin giấy tờ trên cho khai báo lưu trú với cơ quan công an theo quy định.',
    send: 'Gửi thông tin', sent: 'Đã nhận thông tin, cảm ơn quý khách. Hẹn gặp quý khách!', again: 'Quý khách có thể mở lại liên kết này để sửa trước khi đến.',
    locked: 'Lễ tân đã nhập thông tin người ở: vui lòng báo lễ tân nếu cần sửa.', already: (n: number) => `Đã khai ${n} người.`, closedIn: 'Quý khách đã nhận phòng. Chúc quý khách kỳ nghỉ vui vẻ!', closed: 'Liên kết đã hết hạn.',
    upgrade: 'Xem lời mời nâng hạng phòng', privacy: 'Ảnh giấy tờ được đọc ngay trên điện thoại, không gửi đi.',
    needConsent: 'Tích ô đồng ý ở trên trước khi gửi.',
  },
  en: {
    title: 'Online pre-check-in', hello: (n: string) => `Dear ${n}`, intro: 'Share your details before arrival for a faster check-in. Reception will still check original documents when you arrive.',
    stay: 'Booking', people: 'Guests staying', person: (i: number) => (i === 0 ? 'Main guest' : `Guest ${i + 1}`), add: 'Add guest', remove: 'Remove', scan: 'Scan passport / ID',
    name: 'Full name as on document', nat: 'Nationality (2-letter code: GB, US, KR…)', idType: 'Document type', idNo: 'Document number', dob: 'Date of birth', sex: 'Sex',
    types: { CCCD: 'Vietnamese ID card', PASSPORT: 'Passport', OTHER: 'Other (birth certificate…)' }, sexes: { '': '—', MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' },
    arrival: 'Arrival and transfer', eta: 'Expected arrival time', flight: 'Flight number (if any)', pickup: 'I need an airport pick-up (reception will confirm the price)',
    spa: 'Pre-book the spa', spaHint: 'The spa will confirm your time by message.', spaAdd: 'Add a spa booking', min: 'min',
    note: 'Note for the hotel', consent: 'I agree that the hotel uses the document details above for the residence registration required by Vietnamese law.',
    send: 'Send details', sent: 'Thank you, we have received your details. See you soon!', again: 'You can open this link again to make changes before arrival.',
    locked: 'Reception has already entered the guest details: please tell reception if anything needs changing.', already: (n: number) => `${n} guest(s) registered.`, closedIn: 'You have checked in. Enjoy your stay!', closed: 'This link has expired.',
    upgrade: 'See your room upgrade offer', privacy: 'Document photos are read on your phone and never uploaded.',
    needConsent: 'Please tick the consent box above before sending.',
  },
} as const;

const blank = (nat: string): Person => ({ fullName: '', nationality: nat, idType: nat === 'VN' ? 'CCCD' : 'PASSPORT', idNumber: '', dateOfBirth: '', gender: '' });

export function CheckinForm({ token, view }: { token: string; view: PrearrivalView }) {
  const [lang, setLang] = useState<'vi' | 'en'>(view.language);
  const t = T[lang];
  const r = view.reservation;
  const defNat = lang === 'vi' ? 'VN' : '';
  const [people, setPeople] = useState<Person[]>([{ ...blank(defNat), fullName: view.occupants.length ? '' : view.guestName }]);
  const [eta, setEta] = useState(r.eta ?? '');
  const [flight, setFlight] = useState(r.arrivalFlight ?? '');
  const [pickup, setPickup] = useState(r.pickup);
  const [spa, setSpa] = useState<SpaPick[]>(view.spaRequests.map((s) => ({ serviceId: s.serviceId, date: s.date, time: s.time })));
  const [note, setNote] = useState(view.note ?? '');
  const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const max = Math.max(1, r.adults + r.children);
  const set = (i: number, patch: Partial<Person>) => setPeople((p) => p.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const fill = (i: number, s: ScannedId) => set(i, { fullName: s.fullName, nationality: s.nationality, idType: s.idType, idNumber: s.idNumber, dateOfBirth: s.dateOfBirth ?? '', gender: s.gender ?? '' });
  const filled = people.filter((p) => p.fullName.trim() || p.idNumber.trim());
  const lastNight = addDays(r.checkOut, -1);

  if (view.closed) {
    return (
      <Shell property={view.property}>
        <p className="text-center text-muted-foreground">{view.closed === 'CHECKED_IN' ? t.closedIn : t.closed}</p>
      </Shell>
    );
  }
  if (done) {
    return (
      <Shell property={view.property}>
        <p className="text-center font-display text-2xl font-semibold">{t.sent}</p>
        <p className="text-center text-sm text-muted-foreground">{t.again}</p>
        {view.upgradeUrl && <a className={cn(ui.primary, 'mx-auto block w-fit')} href={view.upgradeUrl}>{t.upgrade}</a>}
      </Shell>
    );
  }
  return (
    <Shell property={view.property}>
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 text-xl font-semibold">{t.title}</h1>
        <div className="flex shrink-0 gap-1 text-xs">
          {(['vi', 'en'] as const).map((l) => <button key={l} aria-pressed={lang === l} className={cn('whitespace-nowrap rounded-full px-2.5 py-1', lang === l ? 'bg-primary text-primary-foreground' : 'bg-secondary')} onClick={() => setLang(l)}>{l === 'vi' ? 'Tiếng Việt' : 'English'}</button>)}
        </div>
      </div>
      <p>{t.hello(view.guestName)}</p>
      <p className="text-sm text-muted-foreground">{t.intro}</p>
      <section className="rounded-lg border border-border p-3 text-sm">
        <h2 className="mb-1 font-medium">{t.stay}</h2>
        <p>{view.property.name} · {r.code}</p>
        <p>{fmtDate(r.checkIn)} – {fmtDate(r.checkOut)} · {r.roomTypes.join(', ')} · {r.adults + r.children} {lang === 'vi' ? 'khách' : 'guest(s)'}</p>
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">{t.people}</h2>
        {view.occupants.length > 0 && <p className="text-xs text-muted-foreground">{view.occupantsLocked ? t.locked : t.already(view.occupants.length)} {view.occupants.map((o) => o.fullName).join(', ')}</p>}
        {!view.occupantsLocked && people.map((p, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">{t.person(i)}</span>
              <div className="flex flex-wrap gap-2">
                <IdScanButton label={t.scan} onResult={(s) => fill(i, s)} />
                {people.length > 1 && <button className={ui.small} onClick={() => setPeople((x) => x.filter((_, j) => j !== i))}>{t.remove}</button>}
              </div>
            </div>
            <label className="block space-y-1 text-sm"><span className="text-xs text-muted-foreground">{t.name}</span><input className={cn(ui.input, 'block w-full')} value={p.fullName} onChange={(e) => set(i, { fullName: e.target.value })} maxLength={120} autoComplete="name" /></label>
            <div className="grid grid-cols-2 items-end gap-2">
              <label className="block space-y-1 text-sm"><span className="text-xs text-muted-foreground">{t.nat}</span><input className={cn(ui.input, 'block w-full uppercase')} value={p.nationality} onChange={(e) => { const nat = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2); set(i, { nationality: nat, ...(nat === 'VN' ? { idType: 'CCCD' as const } : nat.length === 2 ? { idType: 'PASSPORT' as const } : {}) }); }} maxLength={2} /></label>
              <label className="block space-y-1 text-sm"><span className="text-xs text-muted-foreground">{t.idType}</span>
                <select className={cn(ui.input, 'block w-full')} value={p.idType} onChange={(e) => set(i, { idType: e.target.value as Person['idType'] })}>
                  {(['CCCD', 'PASSPORT', 'OTHER'] as const).map((k) => <option key={k} value={k}>{t.types[k]}</option>)}
                </select></label>
              <label className="block space-y-1 text-sm"><span className="text-xs text-muted-foreground">{t.idNo}</span><input className={cn(ui.input, 'block w-full')} value={p.idNumber} onChange={(e) => set(i, { idNumber: e.target.value.trim() })} maxLength={30} autoComplete="off" /></label>
              <label className="block space-y-1 text-sm"><span className="text-xs text-muted-foreground">{t.dob}</span><DateInput className={cn(ui.input, 'w-full')} value={p.dateOfBirth} onChange={(e) => set(i, { dateOfBirth: e.target.value })} /></label>
              <label className="block space-y-1 text-sm"><span className="text-xs text-muted-foreground">{t.sex}</span>
                <select className={cn(ui.input, 'block w-full')} value={p.gender} onChange={(e) => set(i, { gender: e.target.value as Person['gender'] })}>
                  {(['', 'MALE', 'FEMALE', 'OTHER'] as const).map((k) => <option key={k} value={k}>{t.sexes[k]}</option>)}
                </select></label>
            </div>
          </div>
        ))}
        {!view.occupantsLocked && people.length < max && <button className={ui.ghost} onClick={() => setPeople((x) => [...x, blank(defNat)])}>{t.add}</button>}
        <p className="text-xs text-muted-foreground">{t.privacy}</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">{t.arrival}</h2>
        <div className="grid grid-cols-2 items-end gap-2">
          <label className="block space-y-1 text-sm"><span className="text-xs text-muted-foreground">{t.eta}</span><TimeInput className={cn(ui.input, 'block w-full')} value={eta} onChange={(e) => setEta(e.target.value)} /></label>
          <label className="block space-y-1 text-sm"><span className="text-xs text-muted-foreground">{t.flight}</span><input className={cn(ui.input, 'block w-full uppercase')} value={flight} onChange={(e) => setFlight(e.target.value.toUpperCase())} maxLength={10} placeholder="VN1823" /></label>
        </div>
        {view.pickupOffered && <label className="flex min-h-11 items-start gap-3 py-1 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={pickup} onChange={(e) => setPickup(e.target.checked)} />{t.pickup}</label>}
      </section>

      {view.spa.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">{t.spa}</h2>
          <p className="text-xs text-muted-foreground">{t.spaHint}</p>
          {spa.map((s, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_8rem_6rem_auto]">
              <select aria-label="Dịch vụ spa / Spa service" className={cn(ui.input, 'col-span-2 sm:col-span-1')} value={s.serviceId} onChange={(e) => setSpa((x) => x.map((y, j) => (j === i ? { ...y, serviceId: e.target.value } : y)))}>
                {view.spa.map((v) => <option key={v.id} value={v.id}>{v.name} · {v.durationMin} {t.min} · {formatVnd(BigInt(v.price))} · {v.place}</option>)}
              </select>
              <DateInput aria-label="Ngày / Date" className={ui.input} value={s.date} min={r.checkIn} max={lastNight} onChange={(e) => setSpa((x) => x.map((y, j) => (j === i ? { ...y, date: e.target.value } : y)))} />
              <TimeInput aria-label="Giờ / Time" className={ui.input} value={s.time} onChange={(e) => setSpa((x) => x.map((y, j) => (j === i ? { ...y, time: e.target.value } : y)))} />
              <button className={cn(ui.small, 'col-span-2 justify-self-start sm:col-span-1')} onClick={() => setSpa((x) => x.filter((_, j) => j !== i))}>{t.remove}</button>
            </div>
          ))}
          {spa.length < 4 && <button className={ui.ghost} onClick={() => setSpa((x) => [...x, { serviceId: view.spa[0].id, date: r.checkIn, time: '16:00' }])}>{t.spaAdd}</button>}
        </section>
      )}

      <label className="block space-y-1 text-sm"><span className="font-medium">{t.note}</span><textarea className={cn(ui.input, 'block min-h-[64px] w-full')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
      <label className="flex min-h-11 items-start gap-3 py-1 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={consent} onChange={(e) => setConsent(e.target.checked)} />{t.consent}</label>
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} blocked={!consent && t.needConsent} onClick={() => start(async () => {
        const res = await submitPrearrival(token, {
          occupants: view.occupantsLocked || !filled.length ? undefined : filled.map((p) => ({ fullName: p.fullName.trim(), nationality: p.nationality, idType: p.idType, idNumber: p.idNumber || undefined, dateOfBirth: p.dateOfBirth || undefined, gender: p.gender || undefined })),
          eta: eta || undefined, arrivalFlight: flight.trim() || undefined, pickup: view.pickupOffered ? pickup : undefined,
          spa: spa.filter((s) => s.serviceId && s.date && s.time), note: note.trim() || undefined, consent,
        });
        setMsg(res.error ?? '');
        if (res.ok) setDone(true);
      })}>{t.send}</GuardButton>
      {msg && <p className="text-sm text-destructive">{msg}</p>}
    </Shell>
  );
}

/** Ấn phẩm khách lưu trú dùng logo đơn vị (quy chuẩn thương hiệu 1.0); đơn vị chưa có logo thì logo Le Collection kèm tên. */
function Shell({ property, children }: { property: { id: string; name: string }; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-6">
      <BrandLogo variant="light" propertyId={property.id} name={property.name} className="mx-auto w-36" />
      {!hasOwnLogo(property.id) && <p className="text-center text-sm font-semibold text-primary">{property.name}</p>}
      {children}
    </main>
  );
}
