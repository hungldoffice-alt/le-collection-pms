'use client';
import { fmtDate } from '@lc/shared';
import { useState, useTransition } from 'react';
import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandLogo, guestTheme, guestThemeStyle, hasOwnLogo } from '@/components/pms/brand';
import { GuardButton } from '@/components/pms/guard-button';
import { cn } from '@/lib/utils';
import { submitSurvey } from './actions';

export interface SurveyView {
  property: { id: string; name: string };
  stay: { checkIn: string; checkOut: string };
  language: 'vi' | 'en';
  expired: boolean;
  submitted: boolean;
}

const T = {
  vi: {
    title: 'Kỳ nghỉ của quý khách thế nào?', stars: (n: number) => `${n} sao`,
    recommend: 'Quý khách có giới thiệu chúng tôi cho bạn bè, người thân?', low: 'Chắc chắn không', high: 'Chắc chắn có',
    comment: 'Điều quý khách thích nhất, hoặc điều chúng tôi nên làm tốt hơn', send: 'Gửi khảo sát',
    thanks: 'Cảm ơn quý khách! Hẹn gặp lại tại Phú Quốc.', sorry: 'Cảm ơn quý khách đã chia sẻ. Quản lý sẽ liên hệ để lắng nghe thêm.',
    review: 'Nếu quý khách hài lòng, xin dành một phút chia sẻ cảm nhận để nhiều du khách biết đến chúng tôi:',
    done: 'Quý khách đã gửi khảo sát này. Cảm ơn quý khách!', expired: 'Khảo sát đã hết hạn. Cảm ơn quý khách đã lưu trú cùng chúng tôi.',
    needStars: 'Quý khách chọn số sao ở đầu trang trước khi gửi.',
  },
  en: {
    title: 'How was your stay?', stars: (n: number) => `${n} star${n > 1 ? 's' : ''}`,
    recommend: 'How likely are you to recommend us to friends and family?', low: 'Not at all', high: 'Extremely likely',
    comment: 'What did you enjoy most, or what could we do better?', send: 'Send',
    thanks: 'Thank you! We hope to welcome you back to Phu Quoc.', sorry: 'Thank you for telling us. A manager will reach out to hear more.',
    review: 'If you enjoyed your stay, a short public review would mean a lot to us:',
    done: 'You have already completed this survey. Thank you!', expired: 'This survey has closed. Thank you for staying with us.',
    needStars: 'Please choose a star rating at the top before sending.',
  },
};

const REVIEW_NAME: Record<string, string> = { google: 'Google', tripadvisor: 'Tripadvisor', booking: 'Booking.com', agoda: 'Agoda', expedia: 'Expedia' };

const dmy = (d: string, _lang: 'vi' | 'en') => fmtDate(d);

export function SurveyForm({ token, view }: { token: string; view: SurveyView }) {
  const [lang, setLang] = useState(view.language);
  const t = T[lang];
  const [rating, setRating] = useState(0);
  const [recommend, setRecommend] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [result, setResult] = useState<'thanks' | 'sorry' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<{ name: string; url: string }[]>([]);
  const [pending, start] = useTransition();
  const closed = view.submitted ? t.done : view.expired ? t.expired : result === 'thanks' ? t.thanks : result === 'sorry' ? t.sorry : null;

  // Bảng màu theo đơn vị (quy chuẩn 2.0), như trang khách /stay
  const th = guestTheme(view.property.id);
  const dim = th.light ? '' : 'opacity-80';
  return (
    <div lang={lang} className="mx-auto min-h-dvh max-w-md bg-background pb-[env(safe-area-inset-bottom)]">
      <header className="lc-aura rounded-b-[2rem] px-5 pb-7 pt-[calc(1rem+env(safe-area-inset-top))]" style={guestThemeStyle(th)}>
        <span className="lc-arch -right-10 top-12 h-52 w-36" aria-hidden />
        <div className="flex items-center justify-between gap-3">
          <p className={cn('flex min-w-0 items-center gap-2 text-sm', dim)}>
            <BrandLogo variant="onDark" propertyId={view.property.id} name={view.property.name} className="w-24 shrink-0 rounded-none" />
            {!hasOwnLogo(view.property.id) && <span className="truncate">{view.property.name}</span>}
          </p>
          <div role="group" aria-label="Language" className="lc-glass flex shrink-0 rounded-full p-0.5 text-xs font-medium">
            {(['vi', 'en'] as const).map((l) => (
              <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l} className={cn('h-11 min-w-11 rounded-full px-3', lang === l ? 'bg-white text-primary shadow-sm' : dim)}>
                {l === 'vi' ? 'Tiếng Việt' : 'English'}
              </button>
            ))}
          </div>
        </div>
        <h1 className="mt-6 font-display text-3xl font-semibold leading-tight">{t.title}</h1>
        <p className={cn('mt-2 text-sm', dim)}>{dmy(view.stay.checkIn, lang)} – {dmy(view.stay.checkOut, lang)}</p>
      </header>

      {closed ? (
        <div className="space-y-5 px-5 py-12 text-center">
          <p className="text-lg">{closed}</p>
          {result === 'thanks' && links.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{t.review}</p>
              <ul className="flex flex-col gap-2">
                {links.map((l) => (
                  <li key={l.name}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center rounded-md border font-medium capitalize">{REVIEW_NAME[l.name] ?? l.name}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <form
          className="space-y-8 px-5 py-6"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await submitSurvey(token, { rating, recommend: recommend ?? undefined, comment: comment.trim() || undefined });
              if (r.error) return setError(r.error);
              setLinks(r.reviewLinks ?? []);
              setResult(r.needsAttention ? 'sorry' : 'thanks');
            });
          }}
        >
          <fieldset className="space-y-2">
            <legend className="sr-only">{t.title}</legend>
            <div role="radiogroup" aria-label={t.title} className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={t.stars(n)} onClick={() => setRating(n)} className="flex size-12 items-center justify-center rounded-md">
                  <Star className={cn('size-9', n <= rating ? 'fill-gold text-gold' : 'text-muted-foreground/40')} aria-hidden />
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="font-display text-lg font-semibold leading-snug">{t.recommend}</legend>
            <div role="radiogroup" aria-label={t.recommend} className="grid grid-cols-6 gap-1.5 sm:grid-cols-11 sm:gap-1">
              {Array.from({ length: 11 }, (_, n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={recommend === n}
                  onClick={() => setRecommend(n)}
                  className={cn('h-11 rounded-md border text-sm font-medium tabular-nums transition-colors', recommend === n ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{t.low}</span>
              <span>{t.high}</span>
            </div>
          </fieldset>

          <label className="block space-y-2">
            <span className="font-display text-lg font-semibold leading-snug">{t.comment}</span>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} rows={4} className="w-full rounded-md border border-input bg-card px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </label>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {/* Nút luôn bấm được: chưa chọn sao thì nói rõ còn thiếu gì, thay cho nút mờ không lời giải thích */}
          <div className="flex flex-col gap-2">
            <GuardButton as={Button} type="submit" size="touch" className="w-full" disabled={pending} blocked={rating === 0 && t.needStars}>{t.send}</GuardButton>
          </div>
        </form>
      )}

      <footer className="px-5 pb-8 pt-2 text-center">
        <BrandLogo variant="light" className="mx-auto w-20" />
      </footer>
    </div>
  );
}
