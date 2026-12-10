import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Màu nhận diện từng cơ sở: dùng nhất quán ở chip lọc, chấm màu, viền trái thẻ, cột lịch phòng. */
export const PROPERTIES: Record<string, { short: string; name: string; dot: string; border: string; soft: string; text: string; stroke: string; ring: string }> = {
  LE_BOUTIQUE: { short: 'Boutique', name: 'Le Boutique Hotel', dot: 'bg-property-boutique', border: 'border-l-property-boutique', soft: 'bg-property-boutique/10', text: 'text-property-boutique', stroke: 'stroke-property-boutique', ring: 'ring-property-boutique' },
  LE_GARDEN: { short: 'Garden', name: 'Le Garden Resort & Spa', dot: 'bg-property-garden', border: 'border-l-property-garden', soft: 'bg-property-garden/10', text: 'text-property-garden', stroke: 'stroke-property-garden', ring: 'ring-property-garden' },
  LE_LODGE: { short: 'Lodge', name: 'Le Lodge & Glamping Cây Sao', dot: 'bg-property-lodge', border: 'border-l-property-lodge', soft: 'bg-property-lodge/10', text: 'text-property-lodge', stroke: 'stroke-property-lodge', ring: 'ring-property-lodge' },
  LE_JARDIN: { short: 'Jardin', name: 'Le Boutique Villa Jardin', dot: 'bg-property-jardin', border: 'border-l-property-jardin', soft: 'bg-property-jardin/10', text: 'text-property-jardin', stroke: 'stroke-property-jardin', ring: 'ring-property-jardin' },
  LE_HARMONY: { short: 'Harmony', name: 'Le Harmony Spa & Wellness', dot: 'bg-property-harmony', border: 'border-l-property-harmony', soft: 'bg-property-harmony/10', text: 'text-property-harmony', stroke: 'stroke-property-harmony', ring: 'ring-property-harmony' },
};
const fallback = { short: '', name: '', dot: 'bg-muted-foreground', border: 'border-l-border', soft: 'bg-muted', text: 'text-muted-foreground', stroke: 'stroke-muted-foreground', ring: 'ring-border' };
export const propertyStyle = (id: string) => PROPERTIES[id] ?? { ...fallback, short: id, name: id };

/** Nhãn cơ sở: chấm màu + tên ngắn. */
export function PropertyTag({ id, full, className }: { id: string; full?: boolean; className?: string }) {
  const p = propertyStyle(id);
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', className)}>
      <span className={cn('size-2 rounded-full', p.dot)} aria-hidden />
      {full ? p.name : p.short}
    </span>
  );
}

/** Chip lọc theo cơ sở (Link): cao 44px trên cảm ứng, đang chọn = nền màu cơ sở. Cuộn ngang trên điện thoại. */
export function PropertyChips({ items, active, href }: { items: { id: string; name: string }[]; active?: string; href: (id: string) => string }) {
  return (
    <nav aria-label="Chọn cơ sở" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
      {items.map((p) => {
        const s = propertyStyle(p.id);
        const on = p.id === active;
        return (
          <Link
            key={p.id}
            href={href(p.id)}
            aria-current={on ? 'page' : undefined}
            className={cn(
              'inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors sm:h-9',
              on ? cn(s.dot, 'border-transparent text-white') : 'border-border bg-card hover:bg-muted',
            )}
          >
            <span className={cn('size-2 rounded-full', on ? 'bg-white/80' : s.dot)} aria-hidden />
            {s.short || p.name}
          </Link>
        );
      })}
    </nav>
  );
}
