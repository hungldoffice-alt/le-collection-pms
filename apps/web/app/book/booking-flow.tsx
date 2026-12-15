'use client';
import { DateInput } from '@/components/pms/date-input';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { API_URL, vnd } from '@/lib/api';

type Img = { url: string; thumbUrl: string; alt: string; width: number | null; height: number | null };
type Avail = { roomTypeId: string; name: string; maxAdults: number; ratePerNight: string; nights: number; total: string; available: number; images?: Img[] };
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

  useEffect(() => {
    if (!hold) return;
    const t = setInterval(() => setLeft(Math.max(0, Math.floor((Date.parse(hold.expiresAt) - Date.now()) / 1000))), 1000);
    return () => clearInterval(t);
  }, [hold]);

  const search = async () => {
    setErr(null);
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
      setLeft(Math.floor((Date.parse(h.expiresAt) - Date.now()) / 1000));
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
      else setErr(`Đã xác nhận đặt phòng ${r.reservationCode}. Khách sạn sẽ liên hệ để thanh toán.${r.leCircle ? ` Anh chị là hội viên Le Circle, ưu đãi ${r.leCircle.discountBp / 100}% tiền phòng được áp khi nhận phòng.` : ''}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const input = 'rounded-md border border-border px-3 py-2';
  const hero = properties.find((p) => p.id === propertyId)?.heroImage;
  return (
    <div className="space-y-5">
      {/* Phase 82: ảnh đã duyệt trong kho ảnh của cơ sở */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {hero && <img src={API_URL + hero.url} alt={hero.alt} className="aspect-[16/7] w-full rounded-lg object-cover" />}
      <div className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-4">
        <select className={input + ' sm:col-span-2'} value={propertyId} onChange={(e) => setProperty(e.target.value)}>
          {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <DateInput className={input} value={checkIn} onChange={(e) => setIn(e.target.value)} />
        <DateInput className={input} value={checkOut} onChange={(e) => setOut(e.target.value)} />
        <Button className="sm:col-span-4" disabled={busy} onClick={search}>Tìm phòng trống</Button>
      </div>

      {err && <p className="rounded-md bg-warning/5 p-3 text-sm text-warning">{err}</p>}

      {!hold && list && (list.length === 0 ? <p className="text-sm">Hết phòng cho ngày đã chọn.</p> : (
        <ul className="space-y-3">
          {list.map((t) => (
            <li key={t.roomTypeId} className="flex items-center justify-between gap-3 rounded-lg border border-border p-4">
              {t.images?.[0] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={API_URL + t.images[0].thumbUrl} alt={t.images[0].alt || t.name} loading="lazy" className="h-20 w-28 shrink-0 rounded-md object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t.name}</div>
                <div className="text-sm text-muted-foreground">{vnd(t.ratePerNight)} ₫/đêm · {t.nights} đêm · còn {t.available} phòng</div>
              </div>
              <div className="text-right">
                <div className="font-semibold tabular-nums">{vnd(t.total)} ₫</div>
                <Button className="mt-1" disabled={busy} onClick={() => pick(t)}>Chọn</Button>
              </div>
            </li>
          ))}
        </ul>
      ))}

      {hold && (
        <form action={confirm} className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <div className="font-medium">{hold.roomType} · {hold.nights} đêm · {vnd(hold.total)} ₫</div>
            <div className={left < 60 ? 'text-destructive' : 'text-muted-foreground'}>Giữ phòng còn {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div>
          </div>
          <input name="fullName" required minLength={2} placeholder="Họ và tên" className={input + ' w-full'} />
          <input name="phone" required placeholder="Số điện thoại" className={input + ' w-full'} />
          <input name="email" type="email" placeholder="Email (không bắt buộc)" className={input + ' w-full'} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="consent" required className="mt-1" />
            <span>Tôi đồng ý để Le Collection xử lý dữ liệu cá nhân cho việc đặt phòng và lưu trú theo Luật Bảo vệ dữ liệu cá nhân 2025.</span>
          </label>
          <Button type="submit" disabled={busy || left === 0} className="w-full">Xác nhận và thanh toán</Button>
        </form>
      )}
    </div>
  );
}
