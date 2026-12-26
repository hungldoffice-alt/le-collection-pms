import Link from 'next/link';
import { shortFromId, UNIT_BRANDS } from '@lc/shared';
import { cn } from '@/lib/utils';
import { ChipsGate } from './chips-gate';

/**
 * Màu nhận diện từng cơ sở theo quy chuẩn thương hiệu 1.0: dùng nhất quán ở chip lọc, chấm màu, viền trái thẻ, cột lịch phòng.
 * Tên đầy đủ và tên ngắn lấy từ quy chuẩn (UNIT_BRANDS). Chữ nhỏ của các đơn vị san hô dùng San hô trầm để đủ tương phản.
 */
const unit = (id: string, key: 'boutique' | 'garden' | 'lodge' | 'jardin' | 'harmony', textKey: string = key) => ({
  short: UNIT_BRANDS[id].short,
  name: UNIT_BRANDS[id].name,
  dot: `bg-property-${key}`,
  border: `border-l-property-${key}`,
  soft: `bg-property-${key}/10`,
  text: `text-property-${textKey}`,
  stroke: `stroke-property-${key}`,
  ring: `ring-property-${key}`,
  // Nền đặc có chữ trắng cỡ nhỏ: san hô #F2795B / #D9603F chỉ đạt 2,7–3,7:1 với chữ trắng nên dùng San hô trầm #A8442C.
  // Chữ là text-property-fg (trắng ở giao diện sáng, sẫm ở giao diện tối vì nền đặc lúc đó là bản màu đã nâng sáng)
  solid: textKey === 'coral-deep' ? 'bg-property-coral-deep text-property-fg' : `bg-property-${key} text-property-fg`,
});
// Tên lớp viết đủ cho Tailwind sinh CSS: bg-property-boutique bg-property-garden bg-property-lodge bg-property-jardin bg-property-harmony
// border-l-property-boutique border-l-property-garden border-l-property-lodge border-l-property-jardin border-l-property-harmony
// bg-property-boutique/10 bg-property-garden/10 bg-property-lodge/10 bg-property-jardin/10 bg-property-harmony/10
// text-property-garden text-property-lodge text-property-coral-deep stroke-property-boutique stroke-property-garden stroke-property-lodge
// stroke-property-jardin stroke-property-harmony ring-property-boutique ring-property-garden ring-property-lodge ring-property-jardin ring-property-harmony
// bg-property-coral-deep
export const PROPERTIES: Record<string, { short: string; name: string; dot: string; border: string; soft: string; text: string; stroke: string; ring: string; solid: string }> = {
  LE_BOUTIQUE: unit('LE_BOUTIQUE', 'boutique', 'coral-deep'),
  LE_GARDEN: unit('LE_GARDEN', 'garden'),
  LE_LODGE: unit('LE_LODGE', 'lodge'),
  LE_JARDIN: unit('LE_JARDIN', 'jardin', 'coral-deep'),
  LE_HARMONY: unit('LE_HARMONY', 'harmony', 'coral-deep'),
};
/** Màu cho cơ sở thêm sau (không ghi cứng): chọn theo mã cơ sở, cố định cho mỗi mã. Tên lớp viết đủ để Tailwind sinh CSS. */
const EXTRA = [
  { dot: 'bg-property-p6', border: 'border-l-property-p6', soft: 'bg-property-p6/10', text: 'text-property-p6', stroke: 'stroke-property-p6', ring: 'ring-property-p6', solid: 'bg-property-p6 text-property-fg' },
  { dot: 'bg-property-p7', border: 'border-l-property-p7', soft: 'bg-property-p7/10', text: 'text-property-p7', stroke: 'stroke-property-p7', ring: 'ring-property-p7', solid: 'bg-property-p7 text-property-fg' },
  { dot: 'bg-property-p8', border: 'border-l-property-p8', soft: 'bg-property-p8/10', text: 'text-property-p8', stroke: 'stroke-property-p8', ring: 'ring-property-p8', solid: 'bg-property-p8 text-property-fg' },
  { dot: 'bg-property-p9', border: 'border-l-property-p9', soft: 'bg-property-p9/10', text: 'text-property-p9', stroke: 'stroke-property-p9', ring: 'ring-property-p9', solid: 'bg-property-p9 text-property-fg' },
  { dot: 'bg-property-p10', border: 'border-l-property-p10', soft: 'bg-property-p10/10', text: 'text-property-p10', stroke: 'stroke-property-p10', ring: 'ring-property-p10', solid: 'bg-property-p10 text-property-fg' },
  { dot: 'bg-property-p11', border: 'border-l-property-p11', soft: 'bg-property-p11/10', text: 'text-property-p11', stroke: 'stroke-property-p11', ring: 'ring-property-p11', solid: 'bg-property-p11 text-property-fg' },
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

/**
 * Tên ngắn của cơ sở để ghi trong câu, ô bảng, lựa chọn, thay cho mã cơ sở (LE_GARDEN → Le Garden).
 * Có danh sách cơ sở thì ưu tiên tên ngắn đã khai ở Hệ thống; không có thì theo quy chuẩn thương hiệu, cơ sở thêm sau suy từ mã.
 * Mã trống trả chuỗi rỗng. Không dùng ở nơi mã chính là thứ cần xem (Hệ thống → Công ty, cơ sở).
 */
export const propertyShort = (id: string | null | undefined, list?: { id: string; name: string; shortName?: string | null }[]) => {
  if (!id) return '';
  const p = list?.find((x) => x.id === id);
  return p?.shortName || propertyStyle(id).short || p?.name || id;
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
  const sample = items[0] ? href(items[0].id) : '';
  return (
    <ChipsGate sample={sample}>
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
    </ChipsGate>
  );
}
