import { BRAND_COLORS } from '@lc/shared';
import { cn } from '@/lib/utils';
import { LC_MARK_BOX, LC_MARK_PATH, LC_MARK_VIEWBOX } from './brand-mark-path';

/**
 * Logo công ty và từng cơ sở (ảnh trong public/brand, nền màu thương hiệu sẵn trong ảnh).
 * Cơ sở chưa có logo (Le Jardin, cơ sở thêm sau) dùng logo Le Collection.
 * Thêm logo cho cơ sở mới: đặt ảnh vào public/brand/<ten>.png và thêm một dòng vào BRAND_LOGOS.
 */
export const COMPANY_LOGO = '/brand/collection.png';
export const COMPANY_MARK = '/brand/mark.svg';
/** Teal Le Collection theo quy chuẩn 1.0 (ảnh logo cũ nền #084C4C, lệch không thấy bằng mắt) */
export const BRAND_TEAL = BRAND_COLORS.teal;

export const BRAND_LOGOS: Record<string, { src: string; w: number; h: number; bg: string }> = {
  LE_COLLECTION: { src: COMPANY_LOGO, w: 640, h: 489, bg: '#084C4C' }, // nền đúng màu có sẵn trong ảnh để không lộ viền
  LE_GARDEN: { src: '/brand/garden.png', w: 640, h: 603, bg: '#084C4C' },
  LE_BOUTIQUE: { src: '/brand/boutique.png', w: 640, h: 599, bg: '#084C4C' },
  LE_HARMONY: { src: '/brand/harmony.png', w: 640, h: 505, bg: '#000000' },
  LE_LODGE: { src: '/brand/lodge.png', w: 640, h: 500, bg: '#0A4C4B' },
};

/** Logo của cơ sở; không có thì logo công ty. */
export const propertyLogo = (id?: string | null) => (id && BRAND_LOGOS[id]) || BRAND_LOGOS.LE_COLLECTION;
export const hasOwnLogo = (id?: string | null) => !!id && !!BRAND_LOGOS[id] && id !== 'LE_COLLECTION';

/**
 * Biểu tượng LC vector (giọt nước / chiếc lá). Mặc định vàng phẳng trên ô Teal; `tone` đổi bản màu theo quy chuẩn
 * (vàng trên teal, trắng trên teal, teal trong suốt, vàng trên đen, vàng / trắng trong suốt). Không đổi tỉ lệ, không thêm hiệu ứng.
 */
export function BrandMark({ className, title = 'Le Collection', tone = 'gold-on-teal' }: { className?: string; title?: string; tone?: 'gold-on-teal' | 'white-on-teal' | 'teal' | 'gold' | 'white' | 'gold-on-black' }) {
  const tile = tone === 'gold-on-teal' || tone === 'white-on-teal' ? BRAND_COLORS.teal : tone === 'gold-on-black' ? '#111111' : null;
  const fill = tone === 'teal' ? BRAND_COLORS.teal : tone === 'white' || tone === 'white-on-teal' ? '#FFFFFF' : BRAND_COLORS.gold;
  // Ô vuông 100 × 100: biểu tượng cao 68, căn giữa (vùng an toàn quanh biểu tượng ≥ 1 X)
  const s = 68 / LC_MARK_BOX.h;
  const tx = 50 - (LC_MARK_BOX.w * s) / 2;
  if (!tile) {
    return (
      <svg viewBox={LC_MARK_VIEWBOX} role="img" aria-label={title} className={cn('h-8 w-auto', className)}>
        <path fillRule="evenodd" fill={fill} d={LC_MARK_PATH} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 100 100" role="img" aria-label={title} className={cn('h-8 w-auto', className)}>
      <rect width="100" height="100" rx="20" fill={tile} />
      <path fillRule="evenodd" fill={fill} d={LC_MARK_PATH} transform={`translate(${tx} 16) scale(${s}) translate(${-LC_MARK_BOX.x} ${-LC_MARK_BOX.y})`} />
    </svg>
  );
}

/** Logo đầy đủ (biểu tượng + tên) của cơ sở hoặc công ty. */
export function BrandLogo({ propertyId, name, className }: { propertyId?: string | null; name?: string; className?: string }) {
  const l = propertyLogo(propertyId);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={l.src} alt={name ?? 'Le Collection'} width={l.w} height={l.h} className={cn('h-auto rounded-xl', className)} style={{ backgroundColor: l.bg }} />;
}
