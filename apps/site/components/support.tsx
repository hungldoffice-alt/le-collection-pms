'use client';
import { useState } from 'react';
import { MessageCircle, Phone, X } from 'lucide-react';
import { COMPANY } from '@/lib/content';
import type { Locale } from '@/lib/locales';
import { t } from '@/lib/i18n';

/** Nút hỗ trợ nổi: Gọi · Zalo · WhatsApp (một số cho mọi cơ sở). */
export function Support({ locale }: { locale: Locale }) {
  const [open, setOpen] = useState(false);
  const item = 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-tealBrand transition-colors hover:bg-creamBg';
  return (
    <div className="fixed bottom-20 right-4 z-40 flex flex-col items-end sm:right-6 md:bottom-6">
      {open && (
        <div className="mb-3 w-56 rounded-2xl border border-tealBrand/10 bg-white p-2 shadow-2xl">
          <p className="px-3 pb-1 pt-2 text-xs font-bold text-tealBrand">{t(locale, 'support_title')}</p>
          <a href={COMPANY.zalo} target="_blank" rel="noopener" className={item}><span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">Zalo</span>Zalo</a>
          <a href={COMPANY.whatsapp} target="_blank" rel="noopener" className={item}><span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] text-white">WA</span>WhatsApp</a>
          <a href={`tel:${COMPANY.phoneTel}`} className={item}><Phone className="h-4 w-4 text-bisque" />{t(locale, 'support_call')} {COMPANY.phone}</a>
        </div>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={t(locale, 'support_title')} aria-expanded={open}
        className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-bisque text-white shadow-xl transition-colors hover:bg-bisqueHover">
        {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
      </button>
    </div>
  );
}
