'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { io } from 'socket.io-client';
import {
  AirVent, AlarmClock, Bath, BedDouble, CarTaxiFront, Check, Clock, Droplets, Flower2, GlassWater, Lightbulb, Luggage, MessageCircle, Moon, ShowerHead, Sparkles, Star, UtensilsCrossed, Wifi,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PropertyStripe } from '@/components/pms/app-shell';
import { propertyStyle } from '@/components/pms/property';
import { API_ORIGIN } from '@/lib/api';
import { cn } from '@/lib/utils';
import { sendFeedback, sendRequest } from './actions';
import type { ConciergePreset, ConciergeView, GuestRequestView } from './types';

type Lang = 'vi' | 'en';

const ICON: Record<string, LucideIcon> = {
  TOWELS: Bath, CLEAN_ROOM: Sparkles, WATER: GlassWater, AMENITIES: Droplets, PILLOW: BedDouble, TURNDOWN: Moon,
  AIRCON: AirVent, WATER_ISSUE: ShowerHead, POWER: Lightbulb, WIFI: Wifi,
  ROOM_SERVICE: UtensilsCrossed, SPA_BOOKING: Flower2,
  LATE_CHECKOUT: Clock, TAXI: CarTaxiFront, WAKE_UP: AlarmClock, LUGGAGE: Luggage, OTHER: MessageCircle,
};

/** Nhóm hiển thị theo việc khách cần, không theo bộ phận nội bộ */
const GROUPS: { kinds: string[]; vi: string; en: string }[] = [
  { kinds: ['HOUSEKEEPING'], vi: 'Phòng của quý khách', en: 'Your room' },
  { kinds: ['MAINTENANCE'], vi: 'Có gì chưa ổn?', en: 'Something not working?' },
  { kinds: ['FNB', 'SPA'], vi: 'Ẩm thực và spa', en: 'Dining and spa' },
  { kinds: ['FRONT_DESK'], vi: 'Lễ tân', en: 'Front desk' },
];

const T = {
  vi: {
    room: 'Phòng', nights: (n: number) => `${n} đêm`, departsToday: 'Hôm nay là ngày trả phòng',
    inactive: 'Trang này hoạt động khi quý khách đã nhận phòng. Cần hỗ trợ, quý khách vui lòng gọi lễ tân.',
    yourRequests: 'Yêu cầu của quý khách', none: 'Chưa có yêu cầu nào.',
    status: { NEW: 'Đã gửi', ACKNOWLEDGED: 'Đang xử lý', DONE: 'Hoàn tất', CANCELLED: 'Đã huỷ' } as Record<string, string>,
    time: 'Giờ mong muốn', timeHint: 'Để trống nếu cần ngay', note: 'Ghi chú cho nhân viên', notePh: 'Ví dụ: 2 khăn lớn, phòng có trẻ nhỏ', noteNeeded: 'Quý khách cần gì? Chúng tôi sẽ liên hệ lại.',
    send: 'Gửi yêu cầu', cancel: 'Đóng', sent: 'Đã gửi. Nhân viên sẽ đến sớm.', sentDup: 'Yêu cầu này đã được gửi trước đó, nhân viên đang xử lý.',
    callback: 'Nhân viên sẽ gọi lại vào phòng để xác nhận.',
    pulse: 'Kỳ nghỉ hôm nay của quý khách thế nào?', pulseComment: 'Điều gì chúng tôi có thể làm tốt hơn?', pulseSend: 'Gửi đánh giá',
    thanks: 'Cảm ơn quý khách đã chia sẻ.', sorry: 'Chúng tôi rất tiếc. Quản lý sẽ liên hệ quý khách ngay.', change: 'Sửa đánh giá',
    stars: (n: number) => `${n} sao`, footer: 'Cần gấp? Vui lòng gọi lễ tân.',
  },
  en: {
    room: 'Room', nights: (n: number) => `${n} night${n > 1 ? 's' : ''}`, departsToday: 'Today is your check-out day',
    inactive: 'This page works once you have checked in. For help, please call the front desk.',
    yourRequests: 'Your requests', none: 'No requests yet.',
    status: { NEW: 'Sent', ACKNOWLEDGED: 'On it', DONE: 'Done', CANCELLED: 'Cancelled' } as Record<string, string>,
    time: 'Preferred time', timeHint: 'Leave empty for as soon as possible', note: 'Note for our team', notePh: 'e.g. 2 large towels, baby in room', noteNeeded: 'What do you need? We will get back to you.',
    send: 'Send request', cancel: 'Close', sent: 'Sent. Our team will be with you shortly.', sentDup: 'This request was already sent and is being handled.',
    callback: 'Our team will call your room to confirm.',
    pulse: 'How is your stay today?', pulseComment: 'What could we do better?', pulseSend: 'Send feedback',
    thanks: 'Thank you for sharing.', sorry: 'We are sorry. A manager will contact you shortly.', change: 'Change rating',
    stars: (n: number) => `${n} star${n > 1 ? 's' : ''}`, footer: 'Urgent? Please call the front desk.',
  },
};

const dmy = (d: string, lang: Lang) => new Date(d + 'T00:00:00Z').toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const hm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

export function StayClient({ token, initial }: { token: string; initial: ConciergeView }) {
  const [lang, setLang] = useState<Lang>('vi');
  const [requests, setRequests] = useState<GuestRequestView[]>(initial.requests);
  const [open, setOpen] = useState<ConciergePreset | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const t = T[lang];
  const accent = propertyStyle(initial.property.id);

  useEffect(() => {
    const saved = localStorage.getItem('lc-lang');
    if (saved === 'en' || saved === 'vi') setLang(saved);
    else if (!navigator.language.toLowerCase().startsWith('vi')) setLang('en');
  }, []);
  const switchLang = (l: Lang) => {
    setLang(l);
    localStorage.setItem('lc-lang', l);
  };

  // Nhân viên bấm "Nhận"/"Xong" thì trạng thái đổi ngay trên điện thoại khách
  useEffect(() => {
    if (!initial.active) return;
    const sock = io(`${API_ORIGIN}/realtime`, { transports: ['websocket'] });
    sock.on('connect', () => sock.emit('subscribe', { rooms: [`stay:${token}`] }));
    sock.on('guest.request.updated', (e: { id: string; status: GuestRequestView['status']; staffNote: string | null }) =>
      setRequests((rs) => rs.map((r) => (r.id === e.id ? { ...r, status: e.status, staffNote: e.staffNote } : r))),
    );
    return () => {
      sock.close();
    };
  }, [token, initial.active]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  const presets = initial.presets;
  const label = (code: string | null) => presets.find((p) => p.code === code)?.[lang] ?? code ?? '';

  return (
    <div lang={lang} className="mx-auto min-h-dvh max-w-md bg-background pb-[env(safe-area-inset-bottom)]">
      <header className="bg-primary px-5 pb-7 pt-[calc(1rem+env(safe-area-inset-top))] text-primary-foreground">
        <div className="flex items-center justify-between gap-3">
          <p className="flex min-w-0 items-center gap-2 text-sm text-white/80">
            <span className={cn('size-2 shrink-0 rounded-full', accent.dot)} aria-hidden />
            <span className="truncate">{initial.property.name}</span>
          </p>
          <div role="group" aria-label="Language" className="flex shrink-0 rounded-full bg-white/10 p-0.5 text-xs font-medium">
            {(['vi', 'en'] as const).map((l) => (
              <button key={l} type="button" onClick={() => switchLang(l)} aria-pressed={lang === l} className={cn('h-11 min-w-11 rounded-full px-3', lang === l ? 'bg-white text-primary' : 'text-white/80')}>
                {l === 'vi' ? 'Tiếng Việt' : 'English'}
              </button>
            ))}
          </div>
        </div>
        <h1 className="mt-6 font-display text-4xl font-semibold leading-none">
          {t.room} {initial.room.number}
        </h1>
        <p className="mt-2 text-sm text-white/75">{initial.room.type}</p>
        {initial.stay && (
          <p className="mt-4 text-sm">
            {dmy(initial.stay.checkIn, lang)} – {dmy(initial.stay.checkOut, lang)} · {t.nights(initial.stay.nights)}
            {initial.stay.departsToday && <span className="mt-1 block text-gold">{t.departsToday}</span>}
          </p>
        )}
      </header>
      <PropertyStripe />

      {!initial.active ? (
        <p className="px-5 py-10 text-center text-muted-foreground">{t.inactive}</p>
      ) : (
        <div className="space-y-8 px-5 py-6">
          {GROUPS.map((g) => {
            const items = presets.filter((p) => g.kinds.includes(p.kind));
            if (!items.length) return null;
            return (
              <section key={g.vi} aria-labelledby={`g-${g.kinds[0]}`} className="space-y-3">
                <h2 id={`g-${g.kinds[0]}`} className="font-display text-lg font-semibold">{g[lang]}</h2>
                <div className="grid grid-cols-2 gap-2.5">
                  {items.map((p) => {
                    const Icon = ICON[p.code] ?? MessageCircle;
                    return (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() => setOpen(p)}
                        className="flex min-h-[5.5rem] flex-col items-start justify-between gap-2 rounded-xl border bg-card p-3.5 text-left text-sm font-medium shadow-sm transition-colors hover:bg-accent active:bg-accent"
                      >
                        <Icon className="size-5 text-primary" aria-hidden />
                        {p[lang]}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <section aria-labelledby="mine" className="space-y-3">
            <h2 id="mine" className="font-display text-lg font-semibold">{t.yourRequests}</h2>
            {requests.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.none}</p>
            ) : (
              <ul className="divide-y rounded-xl border bg-card">
                {requests.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 p-3.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{label(r.preset)}</p>
                      <p className="text-xs text-muted-foreground">
                        {hm(r.createdAt)}
                        {r.preferredTime && ` · ${t.time.toLowerCase()} ${r.preferredTime}`}
                      </p>
                      {r.message && <p className="mt-1 break-words text-muted-foreground">{r.message}</p>}
                      {r.staffNote && <p className="mt-1 break-words text-primary">{r.staffNote}</p>}
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2.5 py-1 text-xs font-medium',
                        r.status === 'DONE' ? 'bg-success/10 text-success' : r.status === 'ACKNOWLEDGED' ? 'bg-info/10 text-info' : r.status === 'CANCELLED' ? 'bg-muted text-muted-foreground' : 'bg-warning/10 text-warning',
                      )}
                    >
                      {r.status === 'DONE' && <Check className="mr-1 inline size-3" aria-hidden />}
                      {t.status[r.status]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <Pulse token={token} lang={lang} initial={initial.feedbackToday} />
        </div>
      )}

      <footer className="px-5 pb-8 pt-2 text-center text-xs text-muted-foreground">
        <p className="font-display text-sm text-foreground">Le Collection</p>
        <p>{t.footer}</p>
      </footer>

      <RequestSheet
        preset={open}
        lang={lang}
        token={token}
        onClose={() => setOpen(null)}
        onSent={(r, dup) => {
          setOpen(null);
          setToast(dup ? t.sentDup : open?.kind === 'FNB' ? `${t.sent} ${t.callback}` : t.sent);
          if (!dup) setRequests((rs) => [r, ...rs]);
        }}
      />

      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-5">
        {toast && <p className="pointer-events-auto max-w-md rounded-xl bg-foreground px-4 py-3 text-sm text-background shadow-lg">{toast}</p>}
      </div>
    </div>
  );
}

function RequestSheet({ preset, lang, token, onClose, onSent }: { preset: ConciergePreset | null; lang: Lang; token: string; onClose: () => void; onSent: (r: GuestRequestView, duplicate: boolean) => void }) {
  const t = T[lang];
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    setTime('');
    setNote('');
    setError(null);
  }, [preset?.code]);
  const needsNote = preset?.code === 'OTHER';

  const submit = () =>
    start(async () => {
      if (!preset) return;
      const res = await sendRequest(token, { preset: preset.code, message: note.trim() || undefined, preferredTime: time || undefined, language: lang });
      if (res.error || !res.data) return setError(res.error ?? 'Error');
      onSent({ id: res.data.id, kind: preset.kind, preset: preset.code, message: note.trim() || null, preferredTime: time || null, status: 'NEW', createdAt: res.data.createdAt, staffNote: null }, !!res.data.duplicate);
    });

  return (
    <Dialog open={!!preset} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-xl">{preset?.[lang]}</DialogTitle>
          <DialogDescription>{needsNote ? t.noteNeeded : preset?.kind === 'FNB' ? t.callback : t.timeHint}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {preset?.askTime && (
            <div className="space-y-1.5">
              <Label htmlFor="req-time">{t.time}</Label>
              <Input id="req-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-12 text-base" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="req-note">{t.note}</Label>
            <textarea
              id="req-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={3}
              required={needsNote}
              placeholder={t.notePh}
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" size="touch" onClick={onClose}>{t.cancel}</Button>
            <Button type="submit" size="touch" disabled={pending || (needsNote && !note.trim())}>{t.send}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Pulse({ token, lang, initial }: { token: string; lang: Lang; initial: ConciergeView['feedbackToday'] }) {
  const t = T[lang];
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [comment, setComment] = useState(initial?.comment ?? '');
  const [saved, setSaved] = useState<number | null>(initial?.rating ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const editing = saved === null;
  const stars = useMemo(() => [1, 2, 3, 4, 5], []);

  const submit = () =>
    start(async () => {
      const res = await sendFeedback(token, { rating, comment: comment.trim() || undefined });
      if (res.error) return setError(res.error);
      setError(null);
      setSaved(rating);
    });

  return (
    <section aria-labelledby="pulse" className="space-y-3 rounded-xl bg-secondary/60 p-4">
      <h2 id="pulse" className="font-display text-lg font-semibold">{t.pulse}</h2>
      <div role="radiogroup" aria-label={t.pulse} className="flex gap-1">
        {stars.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={t.stars(n)}
            disabled={!editing}
            onClick={() => setRating(n)}
            className="flex size-11 items-center justify-center rounded-md disabled:cursor-default"
          >
            <Star className={cn('size-7', n <= rating ? 'fill-gold text-gold' : 'text-muted-foreground/50')} aria-hidden />
          </button>
        ))}
      </div>
      {editing ? (
        rating > 0 && (
          <div className="space-y-3">
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={1000}
              rows={2}
              placeholder={t.pulseComment}
              aria-label={t.pulseComment}
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="button" size="touch" className="w-full" disabled={pending} onClick={submit}>{t.pulseSend}</Button>
          </div>
        )
      ) : (
        <div className="space-y-2 text-sm">
          <p>{saved! < 4 ? t.sorry : t.thanks}</p>
          <Button type="button" variant="link" onClick={() => setSaved(null)}>{t.change}</Button>
        </div>
      )}
    </section>
  );
}
