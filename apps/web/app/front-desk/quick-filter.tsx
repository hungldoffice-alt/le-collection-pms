'use client';
import { Fragment, useState } from 'react';
import { Search } from 'lucide-react';
import { EmptyState } from '@/components/pms/layout';
import { buttonVariants } from '@/components/ui/button';
import { foldText } from '@/lib/front-desk';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

/** Danh sách ngắn nhìn một lượt là thấy: ô lọc chỉ tốn chỗ của một dòng khách */
const MIN_ROWS = 12;

/** Lọc nhanh ngay trên danh sách đang hiện (không gọi máy chủ). `items[].text` đã bỏ dấu sẵn, `node` là một thẻ li. */
export function QuickFilterList({ items, searchHref }: { items: { id: string; text: string; node: React.ReactNode }[]; searchHref: string }) {
  const [q, setQ] = useState('');
  const words = foldText(q).split(/\s+/).filter(Boolean);
  const shown = words.length ? items.filter((i) => words.every((w) => i.text.includes(w))) : items;
  return (
    <div className="space-y-3">
      {items.length >= MIN_ROWS && (
        <div className="relative sm:max-w-sm">
          <label className="sr-only" htmlFor="fd-filter">Lọc danh sách theo tên khách, số phòng, mã đặt phòng</label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input id="fd-filter" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tên khách, số phòng, mã" className={cn(ui.input, 'pl-9')} />
        </div>
      )}
      <p role="status" className="sr-only">{words.length ? `${shown.length} kết quả` : ''}</p>
      {shown.length === 0 ? (
        <EmptyState
          title={`Không thấy "${q.trim()}" trong danh sách này`}
          description="Khách có thể ở tab khác hoặc ngày khác."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className={buttonVariants({ variant: 'outline' })} onClick={() => setQ('')}>Xoá lọc</button>
              <a className={buttonVariants({ variant: 'outline' })} href={searchHref}>Tìm mọi đặt phòng</a>
            </div>
          }
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">{shown.map((i) => <Fragment key={i.id}>{i.node}</Fragment>)}</ul>
      )}
    </div>
  );
}
