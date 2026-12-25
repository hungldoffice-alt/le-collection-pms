import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Thanh tab theo URL (server component): mỗi tab là một đường dẫn, giữ được khi tải lại và chia sẻ link. */
export function LinkTabs({ items, active, className, label = 'Trang con' }: { items: { key: string; label: string; href: string; count?: number | string; /** đọc thay cho số khi số khó hiểu một mình, vd "1/6" */ countLabel?: string }[]; active: string; className?: string; label?: string }) {
  return (
    <nav aria-label={label} className={cn('flex gap-1 overflow-x-auto overflow-y-hidden border-b', className)}>
      {items.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? 'page' : undefined} className={cn('-mb-px inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors', t.key === active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
          {t.label}
          {t.count !== undefined && <span className="rounded-full bg-muted px-1.5 text-2xs tabular-nums" title={t.countLabel} aria-hidden={t.countLabel ? true : undefined}>{t.count}</span>}
          {t.countLabel && <span className="sr-only">{t.countLabel}</span>}
        </Link>
      ))}
    </nav>
  );
}
