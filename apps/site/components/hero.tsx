'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Locale } from '@/lib/locales';
import { t } from '@/lib/i18n';

/** Ảnh nền chuyển cảnh 6 giây, phóng chậm; tắt chuyển cảnh khi người dùng chọn giảm chuyển động. */
export function Hero({ locale, images }: { locale: Locale; images: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (images.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => setI((x) => (x + 1) % images.length), 6000);
    return () => clearInterval(id);
  }, [images.length]);
  const [line1, line2] = t(locale, 'hero_title').split('<br class="hidden sm:inline">');
  return (
    <section className="relative flex h-[85vh] min-h-[580px] w-full items-center justify-center overflow-hidden">
      <div className="lc-hero-bg absolute inset-0">
        {images.map((src, k) => (
          <img key={src} src={src} alt="" aria-hidden={k !== 0} fetchPriority={k === 0 ? 'high' : undefined} className={`absolute inset-0 h-full w-full animate-ken-burns object-cover transition-opacity duration-[1800ms] ${k === i ? 'opacity-100' : 'opacity-0'}`} />
        ))}
      </div>
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 70% 55% at 50% 52%, rgba(8,40,38,.38) 0%, rgba(8,40,38,0) 100%), linear-gradient(180deg, rgba(8,40,38,.55) 0%, rgba(8,40,38,.38) 30%, rgba(13,56,53,.48) 65%, rgba(19,78,74,.88) 100%)' }} />
      <div className="lc-stagger relative z-10 mx-auto mt-8 max-w-4xl px-4 text-center text-creamBg sm:px-6">
        <div style={{ '--i': 0 } as React.CSSProperties} className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3.5 py-1.5 text-xs font-medium uppercase tracking-widest backdrop-blur-sm">
          <span className="h-1.5 w-1.5 rounded-full bg-bisque" />
          <span>{t(locale, 'hero_badge')}</span>
        </div>
        <h1 style={{ '--i': 1 } as React.CSSProperties} className="mx-auto mb-6 max-w-3xl font-display text-[2rem] font-semibold leading-[1.18] tracking-[-0.01em] drop-shadow-sm [text-wrap:balance] sm:text-[2.6rem] lg:max-w-[64rem] lg:text-[3rem]">
          {line1}
          {line2 && (<><br className="hidden sm:inline" />{line2}</>)}
        </h1>
        <p style={{ '--i': 2 } as React.CSSProperties} className="hero-sub mx-auto mb-9 max-w-xl font-serif text-lg font-medium leading-relaxed text-creamBg/90 [text-wrap:balance] sm:max-w-2xl sm:text-xl lg:text-[1.35rem]">
          {t(locale, 'hero_subtitle')}
        </p>
        <div style={{ '--i': 3 } as React.CSSProperties} className="flex flex-wrap items-center justify-center gap-4">
          <Link href={`/${locale}#properties`} className="inline-flex min-h-11 items-center rounded-[6px] bg-bisque px-7 py-3.5 text-sm font-semibold text-white shadow-lg transition-all duration-300 hover:bg-bisqueHover">{t(locale, 'hero_cta_explore')}</Link>
          <Link href={`/${locale}#direct-perks`} className="inline-flex min-h-11 items-center rounded-[6px] border border-white/30 bg-white/15 px-7 py-3.5 text-sm font-medium text-creamBg backdrop-blur-sm transition-all duration-300 hover:bg-white/25">{t(locale, 'hero_cta_perks')}</Link>
        </div>
      </div>
    </section>
  );
}
