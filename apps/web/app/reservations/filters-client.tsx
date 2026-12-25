'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { ListFilter, Loader2, Search, X } from 'lucide-react';
import { DateInput } from '@/components/pms/date-input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

export interface FilterValues { status: string; dateField: string; from: string; to: string; channel: string }
type Opt = readonly [string, string];

/**
 * Tìm và lọc đặt phòng trên một hàng: gõ là tìm (ngừng gõ 0,3 giây), đổi ô lọc nào là áp dụng ngay, không cần bấm Lọc.
 * Gõ từ khoá hoặc lọc tay thì rời chế độ xem nhanh. Điện thoại: ô tìm và nút Lọc mở ngăn chứa các ô lọc.
 */
export function ReservationFilters({ q, values, statuses, dateFields, sources, active }: { q: string; values: FilterValues; statuses: readonly Opt[]; dateFields: readonly Opt[]; sources: Opt[]; active: number }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [term, setTerm] = useState(q);
  const [pending, start] = useTransition();
  const first = useRef(true);
  useEffect(() => setTerm(q), [q]);
  const go = (patch: Record<string, string>, view?: string) => {
    const p = new URLSearchParams(sp.toString());
    p.delete('page');
    if (view) p.set('view', view); else p.delete('view');
    for (const [k, v] of Object.entries(patch)) if (v) p.set(k, v); else p.delete(k);
    start(() => router.replace(`${path}?${p}`, { scroll: false }));
  };
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = term.trim();
    if (t === (sp.get('q') ?? '') || t.length === 1) return; // một ký tự: chờ gõ thêm
    const id = window.setTimeout(() => go({ q: t }, t ? 'all' : sp.get('view') ?? undefined), 300);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);
  // Lọc tay: ghi cả bộ lọc đang hiện vào URL để không rơi lại bộ lọc của chế độ xem nhanh
  const set = (k: keyof FilterValues, v: string) => go({ ...values, [k]: v });
  const clear = () => { setTerm(''); const p = new URLSearchParams(); if (sp.get('property')) p.set('property', sp.get('property')!); p.set('view', 'all'); start(() => router.replace(`${path}?${p}`, { scroll: false })); };

  const controls = (
    <>
      <select aria-label="Trạng thái" className={cn(ui.input, 'md:w-40')} value={values.status.includes(',') ? '' : values.status} onChange={(e) => set('status', e.target.value)}>
        {statuses.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <select aria-label="Lọc theo ngày" className={cn(ui.input, 'md:w-36')} value={values.dateField || 'stay'} onChange={(e) => set('dateField', e.target.value)}>
        {dateFields.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <span className="flex items-center gap-2">
        <span className="min-w-0 flex-1 md:w-[9.5rem] md:flex-none"><DateInput aria-label="Từ ngày" className={ui.input} value={values.from} onChange={(e) => set('from', e.target.value)} /></span>
        <span className="shrink-0 text-sm text-muted-foreground">đến</span>
        <span className="min-w-0 flex-1 md:w-[9.5rem] md:flex-none"><DateInput aria-label="Đến ngày" className={ui.input} value={values.to} min={values.from || undefined} onChange={(e) => set('to', e.target.value)} /></span>
      </span>
      <select aria-label="Nguồn" className={cn(ui.input, 'md:w-36')} value={values.channel} onChange={(e) => set('channel', e.target.value)}>
        <option value="">Mọi nguồn</option>
        {sources.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </>
  );
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 md:min-w-60">
          {pending ? <Loader2 className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden /> : <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />}
          <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setTerm('')} placeholder="Tìm mã, tên khách, số phòng" aria-label="Tìm đặt phòng" enterKeyHint="search" autoComplete="off" className={cn(ui.input, 'bg-card pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden')} />
          {term && <button type="button" onClick={() => setTerm('')} className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:text-foreground" aria-label="Xoá từ khoá"><X className="size-4" /></button>}
        </div>
        <div className="hidden flex-wrap items-center gap-2 md:flex">{controls}</div>
        <Sheet>
          <SheetTrigger asChild><button className={cn(ui.ghost, 'shrink-0 md:hidden')}><ListFilter className="size-4" aria-hidden />Lọc{active > 0 && ` (${active})`}</button></SheetTrigger>
          <SheetContent>
            <SheetHeader><SheetTitle>Lọc đặt phòng</SheetTitle><SheetDescription>Đổi ô nào danh sách cập nhật ngay.</SheetDescription></SheetHeader>
            <div className="flex flex-col gap-3">{controls}</div>
            {active > 0 && <button className={ui.ghost} onClick={clear}>Xoá lọc</button>}
          </SheetContent>
        </Sheet>
        {(active > 0 || q) && <button type="button" className={cn(ui.link, 'hidden md:inline-flex')} onClick={clear}>Xoá lọc</button>}
      </div>
      {term.trim().length === 1 && <p className="mt-1 px-1 text-xs text-muted-foreground">Gõ thêm ít nhất 1 ký tự để tìm.</p>}
    </div>
  );
}
