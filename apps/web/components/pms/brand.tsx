import { cn } from '@/lib/utils';

/**
 * Logo công ty và từng cơ sở (ảnh trong public/brand, nền màu thương hiệu sẵn trong ảnh).
 * Cơ sở chưa có logo (Le Jardin, cơ sở thêm sau) dùng logo Le Collection.
 * Thêm logo cho cơ sở mới: đặt ảnh vào public/brand/<ten>.png và thêm một dòng vào BRAND_LOGOS.
 */
export const COMPANY_LOGO = '/brand/collection.png';
export const COMPANY_MARK = '/brand/mark.png';
export const BRAND_TEAL = '#084C4C';

export const BRAND_LOGOS: Record<string, { src: string; w: number; h: number; bg: string }> = {
  LE_COLLECTION: { src: COMPANY_LOGO, w: 640, h: 489, bg: '#084C4C' },
  LE_GARDEN: { src: '/brand/garden.png', w: 640, h: 603, bg: '#084C4C' },
  LE_BOUTIQUE: { src: '/brand/boutique.png', w: 640, h: 599, bg: '#084C4C' },
  LE_HARMONY: { src: '/brand/harmony.png', w: 640, h: 505, bg: '#000000' },
  LE_LODGE: { src: '/brand/lodge.png', w: 640, h: 500, bg: '#0A4C4B' },
};

/** Logo của cơ sở; không có thì logo công ty. */
export const propertyLogo = (id?: string | null) => (id && BRAND_LOGOS[id]) || BRAND_LOGOS.LE_COLLECTION;
export const hasOwnLogo = (id?: string | null) => !!id && !!BRAND_LOGOS[id] && id !== 'LE_COLLECTION';

/** Biểu tượng (chiếc lá) trên nền xanh thương hiệu: dùng ở thanh trên, nút nhỏ. */
export function BrandMark({ className, title = 'Le Collection' }: { className?: string; title?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={COMPANY_MARK} alt={title} width={183} height={296} className={cn('h-8 w-auto rounded-md', className)} />;
}

/** Logo đầy đủ (biểu tượng + tên) của cơ sở hoặc công ty. */
export function BrandLogo({ propertyId, name, className }: { propertyId?: string | null; name?: string; className?: string }) {
  const l = propertyLogo(propertyId);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={l.src} alt={name ?? 'Le Collection'} width={l.w} height={l.h} className={cn('h-auto rounded-xl', className)} style={{ backgroundColor: l.bg }} />;
}
