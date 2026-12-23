import Link from 'next/link';
import type { PrintLangMode } from '@lc/shared';

/** Phase 84: chọn ngôn ngữ bản in cho khách (ẩn khi in). Khách nước ngoài: English; khách Việt: Tiếng Việt; mặc định song ngữ. */
export function PrintLangSwitch({ base, lang, extra }: { base: string; lang: PrintLangMode; extra?: Record<string, string> }) {
  const opts: [PrintLangMode, string][] = [['vi', 'Tiếng Việt'], ['en', 'English'], ['both', 'Song ngữ']];
  return (
    <span className="flex gap-1 text-xs">
      {opts.map(([k, l]) => (
        <Link key={k} href={`${base}?${new URLSearchParams({ ...(extra ?? {}), lang: k })}`} aria-current={k === lang ? 'true' : undefined} className={`rounded-md border px-2 py-1 ${k === lang ? 'border-primary bg-primary/10 font-medium' : 'border-border'}`}>
          {l}
        </Link>
      ))}
    </span>
  );
}

/** Hiện / ẩn giá trên bản in khi mở ở tab riêng (?price=0|1), cùng kiểu với nút ngôn ngữ */
export function PrintPriceSwitch({ base, lang, price, extra }: { base: string; lang: PrintLangMode; price: boolean; extra?: Record<string, string> }) {
  return (
    <span className="flex gap-1 text-xs">
      {([[true, 'Hiện giá'], [false, 'Ẩn giá']] as const).map(([k, l]) => (
        <Link key={l} href={`${base}?${new URLSearchParams({ ...(extra ?? {}), lang, price: k ? '1' : '0' })}`} aria-current={k === price ? 'true' : undefined} className={`rounded-md border px-2 py-1 ${k === price ? 'border-primary bg-primary/10 font-medium' : 'border-border'}`}>
          {l}
        </Link>
      ))}
    </span>
  );
}

/** Ngôn ngữ mặc định theo quốc tịch khách: Việt Nam => tiếng Việt, có quốc tịch khác => tiếng Anh, chưa rõ => song ngữ */
export function defaultPrintLang(nationality: string | null | undefined): PrintLangMode {
  if (!nationality) return 'both';
  return /^(VN|VNM|VIET ?NAM|VIỆT NAM)$/i.test(nationality.trim()) ? 'vi' : 'en';
}
