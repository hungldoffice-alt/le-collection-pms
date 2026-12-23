'use client';
import * as React from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { plainText } from '@lc/shared';
import { cn } from '@/lib/utils';

/**
 * Tìm ngay trên Lịch phòng: gõ tên khách, mã đặt phòng, nguồn hoặc số phòng; lịch cuộn tới dòng khớp và tô nổi, các thanh khác mờ đi.
 * Chỉ tìm trong khoảng ngày và hạng phòng đang hiện (đọc data-find trên bảng); không thấy thì có đường sang danh sách Đặt phòng.
 * Nút nằm ở góc bảng nên luôn thấy khi cuộn; ô nhập phủ lên hàng Công suất, không che hàng ngày.
 */
export function TapeFind({ propertyId, view }: { propertyId: string; /** đổi khoảng ngày / hạng phòng thì tìm lại */ view: string }) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState('');
  const [hits, setHits] = React.useState<HTMLElement[]>([]);
  const [at, setAt] = React.useState(0);
  const btn = React.useRef<HTMLButtonElement>(null);
  const text = plainText(q);

  React.useEffect(() => {
    const table = btn.current?.closest('table');
    if (!table || !open || !text) { setHits([]); return; }
    const words = text.split(' ');
    const list = [...table.querySelectorAll<HTMLElement>('[data-find]')].filter((el) => {
      const s = el.dataset.find!;
      return el.tagName === 'TH' ? s.startsWith(text) : words.every((w) => s.includes(w));
    });
    table.dataset.finding = 'true';
    for (const el of list) el.dataset.found = 'true';
    setHits(list);
    setAt(0);
    return () => {
      delete table.dataset.finding;
      for (const el of list) delete el.dataset.found;
    };
  }, [open, text, view]);

  // Đưa kết quả đang chọn lên ngay dưới đầu bảng (bàn phím điện thoại che nửa dưới), bên phải cột số phòng
  React.useEffect(() => {
    const el = hits[at];
    const table = el?.closest('table');
    const box = table?.parentElement;
    if (!el || !table || !box) return;
    el.dataset.found = 'current';
    const b = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const head = table.tHead?.getBoundingClientRect().height ?? 0;
    const col = btn.current?.closest('th')?.getBoundingClientRect().width ?? 0;
    box.scrollBy({ top: r.top - b.top - head - 24, left: el.tagName === 'TH' ? 0 : r.left - b.left - col - 16, behavior: 'smooth' });
    return () => { if (el.dataset.found) el.dataset.found = 'true'; };
  }, [hits, at]);

  const step = (n: number) => hits.length && setAt((i) => (i + n + hits.length) % hits.length);
  const close = () => { setOpen(false); setQ(''); btn.current?.focus(); };
  const icon = 'inline-flex size-9 shrink-0 items-center justify-center rounded-md hover:bg-muted disabled:opacity-40';
  return (
    <>
      <button ref={btn} type="button" onClick={() => (open ? close() : setOpen(true))} aria-expanded={open} aria-label="Tìm trên lịch phòng" title="Tìm khách, mã đặt phòng, số phòng trên lịch" className={cn('inline-flex size-9 items-center justify-center rounded-md border bg-card text-primary hover:bg-muted', open && 'border-primary bg-primary text-primary-foreground hover:bg-primary')}>
        <Search className="size-4" />
      </button>
      {open && (
        <div role="search" className="absolute left-0 top-full z-40 w-[min(26rem,100vw)] rounded-br-lg border-b border-r bg-card p-1 font-normal shadow-lg">
          <div className="flex items-center gap-0.5">
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') close();
                else if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
              }}
              enterKeyHint="search"
              aria-label="Tên khách, mã đặt phòng hoặc số phòng"
              placeholder="Tên khách, số phòng"
              className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-base sm:text-sm"
            />
            {text && <span role="status" className="shrink-0 px-1 text-xs tabular-nums text-muted-foreground">{hits.length ? `${at + 1}/${hits.length}` : 'Không thấy'}</span>}
            <button type="button" className={icon} disabled={hits.length < 2} onClick={() => step(-1)} aria-label="Kết quả trước"><ChevronUp className="size-4" /></button>
            <button type="button" className={icon} disabled={hits.length < 2} onClick={() => step(1)} aria-label="Kết quả sau"><ChevronDown className="size-4" /></button>
            <button type="button" className={icon} onClick={close} aria-label="Đóng tìm kiếm"><X className="size-4" /></button>
          </div>
          {text && !hits.length && (
            <Link href={`/reservations?${new URLSearchParams({ property: propertyId, view: 'all', q: q.trim() })}`} className="flex min-h-11 items-center px-2 text-xs text-primary underline-offset-2 hover:underline sm:min-h-9">
              Không có trong lịch này. Tìm mọi đặt phòng
            </Link>
          )}
        </div>
      )}
    </>
  );
}
