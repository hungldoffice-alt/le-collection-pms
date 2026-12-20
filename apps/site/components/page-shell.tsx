import Link from 'next/link';
import { ChevronRight, Phone } from 'lucide-react';
import type { Locale } from '@/lib/locales';
import { COMPANY } from '@/lib/content';
import { u } from '@/lib/ui-text';
import { ZaloWhatsApp } from './sections';

/** Đầu trang con: ảnh nền (hoặc nền teal), đường dẫn quay lại, tiêu đề và đoạn mở đầu. */
export function PageHero({ locale, title, intro, eyebrow, image, imageFit = 'cover', imageBg }: {
  locale: Locale; title: string; intro?: string; eyebrow?: string; image?: string; imageFit?: 'cover' | 'contain'; imageBg?: string;
}) {
  return (
    <section className="relative overflow-hidden bg-tealDark text-creamBg">
      {image && (
        <div className="absolute inset-0" style={imageFit === 'contain' ? { background: imageBg } : undefined}>
          <img src={image} alt="" className={`h-full w-full ${imageFit === 'contain' ? 'object-contain p-16 opacity-60' : 'animate-ken-burns object-cover'}`} />
          <div className="absolute inset-0 bg-gradient-to-t from-tealDark via-tealDark/60 to-tealDark/30" />
        </div>
      )}
      <div className="relative mx-auto max-w-7xl px-4 pb-14 pt-36 sm:px-6 sm:pb-20 sm:pt-44 lg:px-8">
        <nav aria-label="breadcrumb" className="mb-5 flex items-center gap-1.5 text-sm text-creamBg/80">
          <Link href={`/${locale}`} className="inline-flex min-h-10 min-w-10 items-center hover:text-bisqueLight">{u(locale, 'home')}</Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span aria-current="page" className="truncate text-creamBg">{title}</span>
        </nav>
        {eyebrow && <span className="mb-3 inline-block rounded-md bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-creamBg/90">{eyebrow}</span>}
        <h1 className="max-w-3xl font-serif text-4xl font-semibold leading-tight sm:text-5xl">{title}</h1>
        {intro && <p className="mt-4 max-w-2xl text-sm leading-relaxed text-creamBg/85 sm:text-base">{intro}</p>}
      </div>
    </section>
  );
}

/** Khối "cần tư vấn": số điện thoại chung, Zalo, WhatsApp. */
export function ContactCta({ locale }: { locale: Locale }) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-col items-start justify-between gap-5 rounded-2xl bg-tealBrand p-6 text-creamBg sm:flex-row sm:items-center sm:p-8">
        <div>
          <h2 className="font-serif text-2xl font-semibold">{u(locale, 'contact_cta')}</h2>
          <p className="mt-1 max-w-xl text-sm text-creamBg/80">{u(locale, 'contact_cta_text')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <a href={`tel:${COMPANY.phoneTel}`} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-bold text-tealBrand hover:bg-bisque hover:text-white">
            <Phone className="h-4 w-4" aria-hidden="true" />{COMPANY.phone}
          </a>
          <ZaloWhatsApp />
        </div>
      </div>
    </section>
  );
}

/** Đoạn văn nhiều dòng: dòng trống tách đoạn, dòng bắt đầu bằng "- " thành danh sách. */
export function Prose({ text }: { text: string }) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="space-y-4 text-sm leading-relaxed text-ink/85 sm:text-[15px]">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => l.startsWith('- '))) {
          return (
            <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-bisque">
              {lines.map((l) => <li key={l}>{l.slice(2)}</li>)}
            </ul>
          );
        }
        return <p key={i}>{lines.map((l, j) => <span key={j}>{j > 0 && <br />}{l}</span>)}</p>;
      })}
    </div>
  );
}
