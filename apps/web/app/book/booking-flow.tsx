'use client';
import { DateInput } from '@/components/pms/date-input';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { API_URL, vnd } from '@/lib/api';
import { CountdownRing, DoneCheck } from '@/components/pms/motion';
import { guestTheme, guestThemeStyle } from '@/components/pms/brand';
import { cn } from '@/lib/utils';
import { BedDouble, CalendarDays, Search, Users } from 'lucide-react';
import { WebChat } from './web-chat';

type Img = { url: string; thumbUrl: string; alt: string; width: number | null; height: number | null };
type Avail = { roomTypeId: string; name: string; maxAdults: number; maxChildren?: number | null; ratePerNight: string; nights: number; total: string; available: number; images?: Img[] };
type Hold = { holdToken: string; expiresAt: string; reservationCode: string; roomType: string; nights: number; total: string };

const post = async (path: string, body: unknown) => {
  const r = await fetch(API_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(Array.isArray(j.message) ? j.message.join(', ') : j.message ?? `Lỗi ${r.status}`);
  return j;
};

const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const plus = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export function BookingFlow({ properties, utm, initial }: { properties: { id: string; name: string; heroImage?: Img | null }[]; utm?: { utmSource?: string; utmMedium?: string; utmCampaign?: string; referralCode?: string }; initial?: { propertyId?: string; checkIn?: string; checkOut?: string } }) {
  const router = useRouter();
  const [propertyId, setProperty] = useState(initial?.propertyId ?? properties[0].id);
  const [checkIn, setIn] = useState(initial?.checkIn ?? plus(today(), 1));
  const [checkOut, setOut] = useState(initial?.checkOut ?? plus(today(), 3));
  const [list, setList] = useState<Avail[] | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [holdTotal, setHoldTotal] = useState(0);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!hold) return;
    const t = setInterval(() => setLeft(Math.max(0, Math.floor((Date.parse(hold.expiresAt) - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [hold]);

  const search = async () => {
    setErr(null);
    setDone(null);
    setHold(null);
    setBusy(true);
    const r = await fetch(`${API_URL}/booking/availability?propertyId=${propertyId}&checkIn=${checkIn}&checkOut=${checkOut}`);
    setBusy(false);
    if (!r.ok) return setErr((await r.json().catch(() => ({})))?.message ?? 'Không tra được phòng trống');
    setList(await r.json());
  };

  const pick = async (t: Avail) => {
    setErr(null);
    setBusy(true);
    try {
      const h = (await post('/booking/holds', { propertyId, roomTypeId: t.roomTypeId, checkIn, checkOut, ...(utm ?? {}) })) as Hold;
      setHold(h);
      const s0 = Math.floor((Date.parse(h.expiresAt) - Date.now()) / 1000);
      setLeft(s0);
      setHoldTotal(s0);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (f: FormData) => {
    if (!hold) return;
    setErr(null);
    setBusy(true);
    try {
      const r = await post(`/booking/holds/${hold.holdToken}/confirm`, {
        guest: { fullName: f.get('fullName'), phone: f.get('phone'), email: f.get('email') || undefined },
        consent: f.get('consent') === 'on',
      });
      if (r.payment?.paymentRef) router.push(`/pay/${r.payment.paymentRef}`);
      else {
        setHold(null);
        setList(null);
        setDone(`Đã xác nhận đặt phòng ${r.reservationCode}. Khách sạn sẽ liên hệ để thanh toán.${r.leCircle ? ` Anh chị là hội viên Le Circle, ưu đãi ${r.leCircle.discountBp / 100}% tiền phòng được áp khi nhận phòng.` : ''}`);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const input = 'h-12 w-full rounded-xl border border-input bg-card px-3 text-base';
  const prop = properties.find((p) => p.id === propertyId);
  const hero = prop?.heroImage;
  const step = done ? 3 : hold ? 2 : list ? 1 : 0;
  return (
    <div className="space-y-6">
      {/* Phase 82: ảnh đã duyệt trong kho ảnh của cơ sở. Giao diện mới: ảnh phóng chậm, ô tìm phòng kính mờ nổi trên ảnh */}
      <div className="lc-aura relative overflow-hidden rounded-[1.75rem] shadow-float transition-colors duration-500" style={hero ? { color: '#FFFFFF' } : guestThemeStyle(guestTheme(propertyId))}>
        {hero && (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={hero.url} src={API_URL + hero.url} alt={hero.alt} className="lc-kenburns absolute inset-0 -z-10 size-full object-cover" />
        )}
        {hero && <div className="absolute inset-0 -z-10 bg-gradient-to-t from-ink/80 via-ink/30 to-transparent" aria-hidden />}
        {!hero && <span className="lc-arch -right-6 top-6 h-48 w-36" aria-hidden />}
        <div className={cn('px-5 pb-5', hero ? 'pt-40 sm:pt-48' : 'pt-10')}>
          <p className={cn('lc-rise text-xs font-medium uppercase tracking-[0.18em]', !hero && guestTheme(propertyId).light ? '' : 'opacity-80')}>Đến đảo, như về nhà</p>
          <p className="lc-rise mt-1 text-2xl font-semibold leading-tight [text-shadow:0_1px_12px_rgb(0_0_0/0.35)]" style={{ '--i': 1 } as React.CSSProperties}>{prop?.name}</p>
          <div className="lc-rise lc-glass-light mt-4 grid gap-2.5 rounded-2xl p-3 text-foreground sm:grid-cols-[1fr_1fr_auto]" style={{ '--i': 2 } as React.CSSProperties}>
            <label className="relative block sm:col-span-3">
              <span className="sr-only">Cơ sở</span>
              <BedDouble className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <select className={input + ' pl-9 pr-1'} value={propertyId} onChange={(e) => { setProperty(e.target.value); setList(null); setHold(null); }}>
                {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <DateInput className={input} value={checkIn} onChange={(e) => setIn(e.target.value)} aria-label="Ngày nhận phòng" />
            <DateInput className={input} value={checkOut} onChange={(e) => setOut(e.target.value)} aria-label="Ngày trả phòng" />
            <Button size="touch" className="lc-sheen h-12 gap-2 rounded-xl px-5" disabled={busy} onClick={search}>
              <Search className="size-4" aria-hidden />
              Tìm phòng trống
            </Button>
          </div>
        </div>
      </div>

      <ol aria-label="Các bước đặt phòng" className="flex items-center gap-2 text-xs font-medium">
        {['Chọn ngày', 'Chọn phòng', 'Thông tin và thanh toán'].map((l, i) => (
          // Bước đang làm rộng theo tên của nó (trước đây ba bước chia đều, tên bước bị cắt còn "Chọn p…" trên điện thoại)
          <li key={l} aria-current={i === step ? 'step' : undefined} className={cn('flex min-w-0 items-center gap-2', i === step ? 'flex-[0_1_auto] sm:flex-1' : i < 2 ? 'flex-1' : 'flex-none sm:flex-1')}>
            <span className={cn('grid size-7 shrink-0 place-items-center rounded-full border transition-colors duration-300', i < step ? 'border-primary bg-primary text-primary-foreground' : i === step ? 'border-primary text-primary' : 'text-muted-foreground')}>{i + 1}</span>
            <span className={cn('truncate', i === step ? 'text-foreground' : 'hidden text-muted-foreground sm:inline')}>{l}</span>
            {i < 2 && <span className={cn('h-px min-w-2 flex-1 transition-colors duration-500', i < step ? 'bg-primary' : 'bg-border')} aria-hidden />}
          </li>
        ))}
      </ol>

      {err && <p role="alert" className="lc-toast-up rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-warning">{err}</p>}

      {done && (
        <div role="status" className="lc-rise flex items-center gap-4 rounded-2xl border border-success/30 bg-success/5 p-4 text-sm">
          <DoneCheck className="size-12 shrink-0" />
          <p>{done}</p>
        </div>
      )}

      {busy && !list && !hold && (
        <ul className="space-y-3" aria-hidden>
          {[0, 1, 2].map((i) => <li key={i} className="lc-skeleton h-28 rounded-2xl" />)}
        </ul>
      )}

      {!hold && list && (list.length === 0 ? <p className="rounded-2xl border border-dashed p-6 text-center text-sm">Hết phòng cho ngày đã chọn.</p> : (
        <>
        <p className="text-sm text-muted-foreground">Giá đã gồm phí phục vụ và thuế VAT.</p>
        <ul className="space-y-3">
          {list.map((t, i) => (
            <li key={t.roomTypeId} style={{ '--i': i } as React.CSSProperties} className="lc-rise lc-lift flex flex-col gap-3 overflow-hidden rounded-2xl border bg-card p-3 shadow-card sm:flex-row sm:items-center sm:gap-4">
              {t.images?.[0] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={API_URL + t.images[0].thumbUrl} alt={t.images[0].alt || t.name} loading="lazy" className="h-40 w-full shrink-0 rounded-xl object-cover sm:h-24 sm:w-36" />
              ) : (
                <span className="hidden h-24 w-36 shrink-0 place-items-center rounded-xl bg-accent text-primary sm:grid" aria-hidden><BedDouble className="size-7" /></span>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{t.name}</div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Users className="size-3.5" aria-hidden />{t.maxAdults} người lớn{!!t.maxChildren && `, ${t.maxChildren} trẻ em`}</span>
                  <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" aria-hidden />{t.nights} đêm</span>
                  <span className={cn(t.available <= 2 && 'font-medium text-warning')}>còn {t.available} phòng</span>
                </div>
                <div className="mt-1 text-sm text-muted-foreground">{vnd(t.ratePerNight)} ₫/đêm</div>
              </div>
              <div className="flex shrink-0 items-center justify-between gap-3 border-t pt-3 sm:block sm:border-0 sm:pt-0 sm:text-right">
                <div className="font-semibold tabular-nums">{vnd(t.total)} ₫</div>
                <Button className="lc-sheen rounded-full px-6 sm:mt-2" disabled={busy} onClick={() => pick(t)}>Chọn</Button>
              </div>
            </li>
          ))}
        </ul>
        </>
      ))}

      {hold && (
        <form action={confirm} className="lc-rise space-y-3 rounded-2xl border bg-card p-5 shadow-card">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Đang giữ phòng cho quý khách</div>
              <div className="mt-0.5 font-semibold">{hold.roomType} · {hold.nights} đêm · {vnd(hold.total)} ₫</div>
              <div className="text-xs text-muted-foreground">Đã gồm phí phục vụ và thuế VAT</div>
              <div className={cn('text-sm', left < 60 ? 'text-destructive' : 'text-muted-foreground')}>Giữ phòng còn {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div>
            </div>
            <CountdownRing left={left} total={holdTotal || left} label="Giữ phòng còn" className="shrink-0" />
          </div>
          <input name="fullName" required minLength={2} placeholder="Họ và tên" aria-label="Họ và tên" className={input} />
          <input name="phone" required placeholder="Số điện thoại" aria-label="Số điện thoại" inputMode="tel" className={input} />
          <input name="email" type="email" placeholder="Email (không bắt buộc)" aria-label="Email" className={input} />
          <label className="flex min-h-11 items-start gap-3 py-1 text-sm">
            <input type="checkbox" name="consent" required className="mt-0.5 size-5 shrink-0 accent-primary" />
            <span>Tôi đồng ý để Le Collection xử lý dữ liệu cá nhân cho việc đặt phòng và lưu trú theo Luật Bảo vệ dữ liệu cá nhân 2025.</span>
          </label>
          <Button type="submit" size="touch" disabled={busy || left === 0} className="lc-sheen w-full rounded-xl">Xác nhận và thanh toán</Button>
        </form>
      )}
      <WebChat properties={properties} current={propertyId} />
    </div>
  );
}
