'use client';
import { useMemo, useState } from 'react';
import { MapPin, Search, Users } from 'lucide-react';
import type { Locale } from '@/lib/locales';
import { t } from '@/lib/i18n';
import { DateField } from './date-field';

const IN_OUT: Record<Locale, [string, string]> = { vi: ['Ngày nhận phòng', 'Ngày trả phòng'], en: ['Check-in', 'Check-out'], ko: ['체크인', '체크아웃'], zh: ['入住日期', '退房日期'] };

type Option = { code: string; name: string; slug: string; spa: boolean };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

/**
 * Thanh đặt phòng nổi dưới ảnh đầu trang (máy tính), theo bản mẫu.
 * Chọn cơ sở + ngày rồi mở trang đặt phòng của PMS (giá và phòng trống luôn do PMS tính).
 * Le Harmony (spa) không đặt phòng: mở trang Le Harmony để chọn liệu trình.
 */
export function BookingBar({ locale, options, bookBase }: { locale: Locale; options: Option[]; bookBase: string }) {
  const today = useMemo(() => iso(new Date()), []);
  const [code, setCode] = useState(options[0]?.code ?? '');
  const [checkIn, setIn] = useState(() => addDays(today, 3));
  const [checkOut, setOut] = useState(() => addDays(today, 5));
  const [guests, setGuests] = useState('1');
  const nights = Math.max(1, Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000));
  const sel = options.find((o) => o.code === code);

  const onIn = (v: string) => { setIn(v); if (!(v < checkOut)) setOut(addDays(v, 1)); };
  const onOut = (v: string) => setOut(v > checkIn ? v : addDays(checkIn, 1));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (sel?.spa) { window.location.href = `/${locale}/${sel.slug}`; return; }
    const u = new URL(bookBase, window.location.href);
    u.searchParams.set('property', code);
    u.searchParams.set('checkIn', checkIn);
    u.searchParams.set('checkOut', checkOut);
    u.searchParams.set('guests', guests);
    window.location.href = u.toString();
  };

  const label = 'mb-1 block text-[13px] font-semibold uppercase tracking-wider text-tealBrand';
  const date = 'flex min-h-11 w-full items-center justify-between gap-1 rounded border border-slate-200 bg-creamBg/70 px-2 py-1.5 text-sm font-medium text-ink focus-visible:border-tealBrand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tealBrand/40 disabled:opacity-50';
  return (
    <section id="booking-bar-section" className="relative z-30 mx-auto -mt-12 hidden max-w-6xl px-4 sm:px-6 md:block">
      <div className="rounded-xl border border-tealBrand/15 bg-white p-4 shadow-2xl lg:p-5">
        <form onSubmit={submit} className="grid grid-cols-12 items-center gap-3 lg:gap-4">
          <div className="col-span-4 border-r border-slate-200 pr-3">
            <label htmlFor="bb-property" className={label}>{t(locale, 'book_label_property')}</label>
            <div className="relative flex items-center">
              <MapPin className="mr-2 h-4 w-4 shrink-0 text-bisque" />
              <select id="bb-property" value={code} onChange={(e) => setCode(e.target.value)} className="min-h-11 w-full cursor-pointer truncate rounded bg-transparent text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tealBrand/40">
                {options.map((o) => <option key={o.code} value={o.code}>{o.name}{o.spa ? ` ${t(locale, 'spa_option')}` : ''}</option>)}
              </select>
            </div>
          </div>
          <div className="col-span-4 border-r border-slate-200 pr-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[13px] font-semibold uppercase tracking-wider text-tealBrand">{t(locale, 'book_label_dates')}</span>
              {!sel?.spa && <span className="rounded bg-bisque/10 px-2 py-0.5 text-xs font-semibold text-bisque">{nights} {t(locale, 'nights')}</span>}
            </div>
            <div className="grid grid-cols-2 items-center gap-2">
              <DateField locale={locale} label={IN_OUT[locale][0]} value={checkIn} min={today} onChange={onIn} className={date} />
              <DateField locale={locale} label={IN_OUT[locale][1]} value={checkOut} min={addDays(checkIn, 1)} onChange={onOut} className={date} disabled={sel?.spa} />
            </div>
          </div>
          <div className="col-span-2 pr-2">
            <label htmlFor="bb-guests" className={label}>{t(locale, 'book_label_guests')}</label>
            <div className="flex items-center">
              <Users className="mr-2 h-4 w-4 shrink-0 text-bisque" />
              <select id="bb-guests" value={guests} onChange={(e) => setGuests(e.target.value)} className="min-h-11 w-full cursor-pointer rounded bg-transparent text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tealBrand/40">
                {(['1', '2', '3', '4'] as const).map((g) => <option key={g} value={g}>{t(locale, `guests_${g}`)}</option>)}
              </select>
            </div>
          </div>
          <div className="col-span-2">
            <button type="submit" className="flex h-12 w-full items-center justify-center gap-1.5 rounded-[8px] bg-tealBrand px-3 text-xs font-semibold text-creamBg shadow-md transition-all duration-300 hover:bg-bisque lg:text-sm">
              <Search className="h-4 w-4 shrink-0" />{t(locale, 'book_btn_check')}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
