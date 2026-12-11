'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Ô tìm đặt phòng nổi bật: tự tìm sau khi ngừng gõ 0,3 giây (không cần bấm Lọc), giữ các bộ lọc khác.
 * Gõ từ khoá thì chuyển sang xem "Tất cả" để không bị giới hạn bởi chế độ xem nhanh. Esc hoặc × để xoá.
 */
export function ReservationSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(initial);
  const [pending, start] = useTransition();
  const first = useRef(true);
  useEffect(() => setQ(initial), [initial]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const term = q.trim();
    if (term === (sp.get('q') ?? '')) return;
    if (term.length === 1) return; // chờ gõ thêm
    const t = window.setTimeout(() => {
      const p = new URLSearchParams(sp.toString());
      p.delete('page');
      if (term) {
        p.set('q', term);
        p.set('view', 'all');
      } else p.delete('q');
      start(() => router.replace(`${path}?${p}`, { scroll: false }));
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  return (
    <div className="relative">
      {pending ? <Loader2 className="absolute left-3.5 top-1/2 size-5 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden /> : <Search className="absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />}
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setQ('')}
        placeholder="Tìm mã đặt phòng, mã OTA, tên khách hoặc số phòng"
        aria-label="Tìm đặt phòng"
        enterKeyHint="search"
        autoComplete="off"
        className={cn('h-12 w-full rounded-xl border border-input bg-secondary pl-11 pr-11 text-base shadow-sm outline-none focus:bg-card placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden')}
      />
      {q && (
        <button type="button" onClick={() => setQ('')} className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted" aria-label="Xoá từ khoá">
          <X className="size-4" />
        </button>
      )}
      {q.trim().length === 1 && <p className="mt-1 px-1 text-xs text-muted-foreground">Gõ thêm ít nhất 1 ký tự để tìm.</p>}
    </div>
  );
}
