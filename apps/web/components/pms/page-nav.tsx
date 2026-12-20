import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Số trang hợp lệ từ ?page= (bắt đầu từ 1) */
export const pageOf = (raw: string | undefined, total: number, size: number) => Math.min(Math.max(1, Number.parseInt(raw ?? '1', 10) || 1), Math.max(1, Math.ceil(total / size)));

/**
 * Chia trang cho danh sách dài (sơ đồ menu 21/12: trang dài hàng chục nghìn px khó cuộn). Liên kết thường, không cần JS;
 * hiện "Trang 2 / 7 · 51–100 trong 320" và nút trước, sau cao 44px.
 */
export function PageNav({ total, page, size, href, unit = 'dòng', className }: { total: number; page: number; size: number; href: (page: number) => string; unit?: string; className?: string }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const btn = 'inline-flex min-h-11 items-center gap-1 rounded-md border border-border bg-card px-3 text-sm font-medium';
  return (
    <nav aria-label="Chuyển trang" className={cn('flex flex-wrap items-center justify-between gap-2 text-sm', className)}>
      <span className="text-muted-foreground">
        Trang {page} / {pages} · {from.toLocaleString('vi-VN')}–{to.toLocaleString('vi-VN')} trong {total.toLocaleString('vi-VN')} {unit}
      </span>
      <span className="flex gap-2">
        {page > 1 ? <Link href={href(page - 1)} className={btn} rel="prev"><ChevronLeft className="size-4" aria-hidden />Trước</Link> : <span className={cn(btn, 'opacity-50')} aria-disabled="true"><ChevronLeft className="size-4" aria-hidden />Trước</span>}
        {page < pages ? <Link href={href(page + 1)} className={btn} rel="next">Sau<ChevronRight className="size-4" aria-hidden /></Link> : <span className={cn(btn, 'opacity-50')} aria-disabled="true">Sau<ChevronRight className="size-4" aria-hidden /></span>}
      </span>
    </nav>
  );
}
