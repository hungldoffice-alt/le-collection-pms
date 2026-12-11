import Link from 'next/link';
import { shortFromId } from '@lc/shared';
import { cn } from '@/lib/utils';

/** Màu nhận diện từng cơ sở: dùng nhất quán ở chip lọc, chấm màu, viền trái thẻ, cột lịch phòng. */
export const PROPERTIES: Record<string, { short: string; name: string; dot: string; border: string; soft: string; text: string; stroke: string; ring: string }> = {
  LE_BOUTIQUE: { short: 'Boutique', name: 'Le Boutique Hotel', dot: 'bg-property-boutique', border: 'border-l-property-boutique', soft: 'bg-property-boutique/10', text: 'text-property-boutique', stroke: 'stroke-property-boutique', ring: 'ring-property-boutique' },
  LE_GARDEN: { short: 'Garden', name: 'Le Garden Resort & Spa', dot: 'bg-property-garden', border: 'border-l-property-garden', soft: 'bg-property-garden/10', text: 'text-property-garden', stroke: 'stroke-property-garden', ring: 'ring-property-garden' },
  LE_LODGE: { short: 'Lodge', name: 'Le Lodge & Glamping Cây Sao', dot: 'bg-property-lodge', border: 'border-l-property-lodge', soft: 'bg-property-lodge/10', text: 'text-property-lodge', stroke: 'stroke-property-lodge', ring: 'ring-property-lodge' },
  LE_JARDIN: { short: 'Jardin', name: 'Le Boutique Villa Jardin', dot: 'bg-property-jardin', border: 'border-l-property-jardin', soft: 'bg-property-jardin/10', text: 'text-property-jardin', stroke: 'stroke-property-jardin', ring: 'ring-property-jardin' },
  LE_HARMONY: { short: 'Harmony', name: 'Le Harmony Spa & Wellness', dot: 'bg-property-harmony', border: 'border-l-property-harmony', soft: 'bg-property-harmony/10', text: 'text-property-harmony', stroke: 'stroke-property-harmony', ring: 'ring-property-harmony' },
};
/** Màu cho cơ sở thêm sau (không ghi cứng): chọn theo mã cơ sở, cố định cho mỗi mã. Tên lớp viết đủ để Tailwind sinh CSS. */
const EXTRA = [
  { dot: 'bg-property-p6', border: 'border-l-property-p6', soft: 'bg-property-p6/10', text: 'text-property-p6', stroke: 'stroke-property-p6', ring: 'ring-property-p6' },
  { dot: 'bg-property-p7', border: 'border-l-property-p7', soft: 'bg-property-p7/10', text: 'text-property-p7', stroke: 'stroke-property-p7', ring: 'ring-property-p7' },
  { dot: 'bg-property-p8', border: 'border-l-property-p8', soft: 'bg-property-p8/10', text: 'text-property-p8', stroke: 'stroke-property-p8', ring: 'ring-property-p8' },
  { dot: 'bg-property-p9', border: 'border-l-property-p9', soft: 'bg-property-p9/10', text: 'text-property-p9', stroke: 'stroke-property-p9', ring: 'ring-property-p9' },
  { dot: 'bg-property-p10', border: 'border-l-property-p10', soft: 'bg-property-p10/10', text: 'text-property-p10', stroke: 'stroke-property-p10', ring: 'ring-property-p10' },
  { dot: 'bg-property-p11', border: 'border-l-property-p11', soft: 'bg-property-p11/10', text: 'text-property-p11', stroke: 'stroke-property-p11', ring: 'ring-property-p11' },
];
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const cache = new Map<string, (typeof PROPERTIES)[string]>();
export const propertyStyle = (id: string) => {
  if (PROPERTIES[id]) return PROPERTIES[id];
  let s = cache.get(id);
  if (!s) {
    s = { ...EXTRA[hash(id) % EXTRA.length], short: shortFromId(id), name: id };
    cache.set(id, s);
  }
  return s;
};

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
    <nav aria-label="Chọn cơ sở" className="-mx-4 flex overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
      <div className="inline-flex gap-1 rounded-full bg-secondary p-1">
      {items.map((p) => {
        const s = propertyStyle(p.id);
        const on = p.id === active;
        return (
          <Link
            key={p.id}
            href={href(p.id)}
            aria-current={on ? 'page' : undefined}
            className={cn(
              // Nút phân đoạn: nền #F3F1EC, mục đang chọn nổi lên nền trắng, chấm màu cơ sở
              'inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors',
              on ? 'bg-card text-foreground shadow-card ring-1 ring-border' : 'text-muted-foreground hover:bg-card/60 hover:text-foreground',
            )}
          >
            <span className={cn('size-2.5 rounded-full', s.dot)} aria-hidden />
            {s.short || p.name}
          </Link>
        );
      })}
      </div>
    </nav>
  );
}
