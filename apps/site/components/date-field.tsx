'use client';
import { useRef } from 'react';
import { CalendarDays } from 'lucide-react';
import type { Locale } from '@/lib/locales';

const TAG: Record<Locale, string> = { vi: 'vi-VN', en: 'en-GB', ko: 'ko-KR', zh: 'zh-CN' };

/**
 * Rà UX 21/12: ô ngày của trình duyệt hiện theo ngôn ngữ máy (máy tiếng Anh ra 12/21/2026 trên trang tiếng Việt) và mất viền khi chọn bằng bàn phím.
 * Nút hiện ngày theo ngôn ngữ của trang (21/12/2026, 2026. 12. 21.), bấm mở bảng chọn ngày của trình duyệt; giá trị vẫn là yyyy-mm-dd.
 */
export function DateField({ locale, value, min, onChange, label, disabled, className }: { locale: Locale; value: string; min?: string; onChange: (v: string) => void; label: string; disabled?: boolean; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const text = value ? new Intl.DateTimeFormat(TAG[locale], { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`)) : '';
  const open = () => {
    const el = ref.current;
    if (!el || disabled) return;
    try { el.showPicker(); } catch { el.focus(); el.click(); }
  };
  return (
    <span className="relative block">
      <button type="button" onClick={open} disabled={disabled} aria-label={`${label}: ${text}`} className={className}>
        <span className="tabular-nums">{text}</span>
        <CalendarDays className="h-4 w-4 shrink-0 opacity-70" aria-hidden />
      </button>
      <input ref={ref} type="date" tabIndex={-1} aria-hidden value={value} min={min} disabled={disabled} onChange={(e) => e.target.value && onChange(e.target.value)} className="pointer-events-none absolute bottom-0 left-0 h-px w-px opacity-0" />
    </span>
  );
}
