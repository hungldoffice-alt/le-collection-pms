import { BRAND_COLORS, contrastRatio, UNIT_BRANDS } from '@lc/shared';
import { cn } from '@/lib/utils';
import { LC_MARK_BOX, LC_MARK_PATH, LC_MARK_VIEWBOX } from './brand-mark-path';

/**
 * Logo công ty và từng cơ sở: bản dọc cắt từ file Quy chuẩn thương hiệu 1.0 (trang "Hệ thống logo", 640 × 558, nền màu đơn vị có sẵn trong ảnh).
 * Tạm dùng tới khi có bộ SVG trong thư mục logos/ của quy chuẩn (chủ đầu tư chốt "lấy tạm trong file", 13/12/2026).
 * Villa Jardin chưa có logo riêng: dùng logo dòng Le Boutique (bỏ dòng phụ "Hotel Phú Quốc"), tên cơ sở hiện kèm (`shared`).
 * Cơ sở thêm sau chưa có logo dùng logo Le Collection. Thêm logo: đặt ảnh vào public/brand/<ten>.png và thêm một dòng vào BRAND_LOGOS.
 */
export const COMPANY_LOGO = '/brand/collection.png';
export const COMPANY_MARK = '/brand/mark.svg';
export const BRAND_TEAL = BRAND_COLORS.teal;

type LogoAsset = { src: string; w: number; h: number; bg: string; shared?: boolean };
const UNIT_LOGO = (file: string, bg: string, shared = false): LogoAsset => ({ src: `/brand/${file}.png`, w: 640, h: 558, bg, shared });

export const BRAND_LOGOS: Record<string, LogoAsset> = {
  LE_COLLECTION: UNIT_LOGO('collection', BRAND_COLORS.teal),
  LE_GARDEN: UNIT_LOGO('garden', UNIT_BRANDS.LE_GARDEN.bg),
  LE_LODGE: UNIT_LOGO('lodge', UNIT_BRANDS.LE_LODGE.bg),
  LE_BOUTIQUE: UNIT_LOGO('boutique', UNIT_BRANDS.LE_BOUTIQUE.bg),
  LE_JARDIN: UNIT_LOGO('boutique-line', UNIT_BRANDS.LE_JARDIN.bg, true),
  LE_HARMONY: UNIT_LOGO('harmony', UNIT_BRANDS.LE_HARMONY.bg),
};

/** Logo của cơ sở; không có thì logo công ty. */
export const propertyLogo = (id?: string | null) => (id && BRAND_LOGOS[id]) || BRAND_LOGOS.LE_COLLECTION;
/** Logo mang tên riêng cơ sở (logo chung dòng hay logo công ty thì nơi hiển thị in thêm tên cơ sở) */
export const hasOwnLogo = (id?: string | null) => !!id && !!BRAND_LOGOS[id] && id !== 'LE_COLLECTION' && !BRAND_LOGOS[id].shared;
/** Nền dải tiêu đề chữ trắng theo cơ sở: màu nền logo nếu chữ trắng đọc được (≥ 4,5 : 1), không thì Teal */
export const headerBg = (id?: string | null) => {
  const bg = propertyLogo(id).bg;
  return contrastRatio(bg, '#FFFFFF') >= 4.5 ? bg : BRAND_COLORS.teal;
};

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
