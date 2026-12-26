import { BRAND_COLORS, TRI_COLOR_MARK, contrastRatio, UNIT_BRANDS } from '@lc/shared';
import { cn } from '@/lib/utils';
import { LC_MARK_BOX, LC_MARK_LOOP, LC_MARK_SPLIT, LC_MARK_VIEWBOX, LC_MARK_WINGS } from './brand-mark-path';

/**
 * Logo công ty và từng cơ sở theo Quy chuẩn thương hiệu 2.0 (13/12/2026): bộ SVG chính thức trong thư mục logos/ của quy chuẩn
 * (bản gốc lưu ở nhánh chuyển tệp, chép vào public/brand/, đã bỏ phần siêu dữ liệu). Mỗi cơ sở có bản dọc (dùng trên thẻ, trang khách)
 * và bản ngang; tiêu đề bản in dùng bản dọc trong suốt (giấy trắng). Mỗi bản có nền màu đơn vị và bản trong suốt cho nền sáng / giấy trắng.
 * Logo công ty là logo ba sắc (vòng Teal, cánh trái Xanh rừng, cánh phải San hô; trên nền Teal: Ngà, Vàng sáng, San hô sáng).
 * Cơ sở thêm sau chưa có logo dùng logo Le Collection. Thêm logo: chép SVG vào public/brand/<ten>-<dung|ngang>[-sang].svg và thêm một dòng vào BRAND_LOGOS.
 */
export const BRAND_TEAL = BRAND_COLORS.teal;

type Art = { src: string; w: number; h: number };
type LogoAsset = Art & {
  /** Màu nền đơn vị (đã có sẵn trong bản có nền) */
  bg: string;
  /** Bản ngang có nền, bản dọc / ngang trong suốt cho nền sáng */
  horizontal: Art;
  light: Art;
  lightHorizontal: Art;
  /** Bản dọc nền trong suốt, chữ sáng: đặt trên nền tối có hoạ tiết (đầu trang khách, đăng nhập) mà không lộ ô vuông nền */
  onDark: Art;
  /** Logo dùng chung với cơ sở khác: nơi hiển thị in thêm tên cơ sở */
  shared?: boolean;
};
const art = (file: string, w: number, h: number): Art => ({ src: `/brand/${file}.svg`, w, h });
/** Kích thước theo viewBox của từng file SVG */
const LOGO = (key: string, bg: string, dung: [number, number], ngang: [number, number], shared = false): LogoAsset => ({
  ...art(`${key}-dung`, ...dung),
  bg,
  horizontal: art(`${key}-ngang`, ...ngang),
  light: art(`${key}-dung-sang`, ...dung),
  lightHorizontal: art(`${key}-ngang-sang`, ...ngang),
  onDark: art(`${key}-dung-trong`, ...dung),
  shared,
});

export const BRAND_LOGOS: Record<string, LogoAsset> = {
  LE_COLLECTION: LOGO('collection', BRAND_COLORS.teal, [2309, 1538], [3678, 1464]),
  LE_GARDEN: LOGO('garden', UNIT_BRANDS.LE_GARDEN.bg, [1776, 1679], [3009, 1464]),
  LE_LODGE: LOGO('lodge', UNIT_BRANDS.LE_LODGE.bg, [2064, 1679], [3367, 1464]),
  LE_BOUTIQUE: LOGO('boutique', UNIT_BRANDS.LE_BOUTIQUE.bg, [2050, 1679], [3353, 1464]),
  LE_JARDIN: LOGO('jardin', UNIT_BRANDS.LE_JARDIN.bg, [2050, 1679], [3353, 1464]),
  LE_HARMONY: LOGO('harmony', UNIT_BRANDS.LE_HARMONY.bg, [2050, 1679], [3353, 1464]),
};
export const COMPANY_LOGO = BRAND_LOGOS.LE_COLLECTION.src;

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
 * Bảng màu đầu trang khách (/stay, /pay, /book) theo quy chuẩn 2.0 của từng đơn vị, kèm màu quầng sáng (cặp màu vòm cùng tông).
 * light = nền sáng (Le Harmony: Kem, chữ San hô trầm); còn lại nền đậm chữ trắng.
 * Dòng San hô (Le Boutique, Villa Jardin): nền San hô trầm #A8442C vì chữ trắng trên San hô #F2795B chỉ 2,7 : 1; quầng San hô #F2795B / #F48A6F.
 */
export interface GuestTheme { base: string; glow1: string; glow2: string; light: boolean; text: string; logo: 'onDark' | 'light' }
export const guestTheme = (id?: string | null): GuestTheme => {
  const u = id ? UNIT_BRANDS[id] : undefined;
  if (u?.family === 'FOREST') return { base: u.bg, glow1: '#244C38', glow2: '#E2BE6A', light: false, text: '#FFFFFF', logo: 'onDark' };
  if (u?.family === 'CORAL') return { base: '#A8442C', glow1: '#F2795B', glow2: '#F48A6F', light: false, text: '#FFFFFF', logo: 'onDark' };
  if (u?.family === 'CREAM_CORAL') return { base: u.bg, glow1: '#EEDCC6', glow2: '#F2795B', light: true, text: u.text, logo: 'onDark' };
  return { base: BRAND_COLORS.teal, glow1: '#11605E', glow2: '#D9603F', light: false, text: '#FFFFFF', logo: 'onDark' };
};
/** Biến CSS cho .lc-aura theo bảng màu đơn vị */
export const guestThemeStyle = (t: GuestTheme): React.CSSProperties =>
  ({ backgroundColor: t.base, color: t.text, '--aura-1': t.glow1, '--aura-2': t.glow2 } as React.CSSProperties);

export type MarkTone = 'tri' | 'tri-dark' | 'tri-on-teal' | 'gold-on-teal' | 'white-on-teal' | 'teal' | 'gold' | 'white' | 'gold-on-black';
const TONES: Record<MarkTone, { tile: string | null; loop: string; left: string; right: string }> = {
  tri: { tile: null, ...TRI_COLOR_MARK.light },
  // Không ô nền, đặt thẳng trên nền tối của giao diện tối (bộ màu nền tối của quy chuẩn 2.0)
  'tri-dark': { tile: null, ...TRI_COLOR_MARK.dark },
  'tri-on-teal': { tile: BRAND_COLORS.teal, ...TRI_COLOR_MARK.dark },
  'gold-on-teal': { tile: BRAND_COLORS.teal, loop: BRAND_COLORS.gold, left: BRAND_COLORS.gold, right: BRAND_COLORS.gold },
  'white-on-teal': { tile: BRAND_COLORS.teal, loop: '#FFFFFF', left: '#FFFFFF', right: '#FFFFFF' },
  teal: { tile: null, loop: BRAND_COLORS.teal, left: BRAND_COLORS.teal, right: BRAND_COLORS.teal },
  gold: { tile: null, loop: BRAND_COLORS.gold, left: BRAND_COLORS.gold, right: BRAND_COLORS.gold },
  white: { tile: null, loop: '#FFFFFF', left: '#FFFFFF', right: '#FFFFFF' },
  'gold-on-black': { tile: '#111111', loop: BRAND_COLORS.gold, left: BRAND_COLORS.gold, right: BRAND_COLORS.gold },
};

/** Trộn màu hex với trắng (sáng hơn) hoặc đen (tối hơn), t từ 0 đến 1: dùng cho bản nổi khối */
const blend = (hex: string, to: 0 | 255, t: number) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + to * t).toString(16).padStart(2, '0')).join('')}`;
const lighter = (hex: string, t: number) => blend(hex, 255, t);
const darker = (hex: string, t: number) => blend(hex, 0, t);

/**
 * Ba phần của biểu tượng (vòng, cánh trái, cánh phải) theo màu đã chọn; `id` để clipPath không trùng giữa các biểu tượng trên trang.
 * `depth`: bản nổi khối (anh HungLD yêu cầu 26/12 cho logo thanh trên): vẫn ba màu thương hiệu, mỗi phần chuyển sắc từ sáng (trên trái)
 * sang tối (dưới phải), hai cánh tối dần về nếp gấp giữa như hai mặt của một khối, có bóng đổ bên dưới. Mức "nổi khối rõ" anh chọn 26/12.
 */
function MarkParts({ id, loop, left, right, depth }: { id: string; loop: string; left: string; right: string; depth?: boolean }) {
  const { w, h } = LC_MARK_BOX;
  return (
    <>
      <defs>
        <clipPath id={`${id}-l`}><rect x="-10" y="-10" width={LC_MARK_SPLIT + 10} height={h + 20} /></clipPath>
        <clipPath id={`${id}-r`}><rect x={LC_MARK_SPLIT} y="-10" width={w - LC_MARK_SPLIT + 10} height={h + 20} /></clipPath>
        {depth && (
          <>
            <linearGradient id={`${id}-g1`} gradientUnits="userSpaceOnUse" x1={w * 0.14} y1={h * 0.04} x2={w * 0.84} y2={h * 0.67}>
              <stop offset="0" stopColor={lighter(loop, 0.3)} /><stop offset="0.5" stopColor={loop} /><stop offset="1" stopColor={darker(loop, 0.38)} />
            </linearGradient>
            <linearGradient id={`${id}-g2`} gradientUnits="userSpaceOnUse" x1="0" y1={h * 0.6} x2={LC_MARK_SPLIT} y2={h * 0.84}>
              <stop offset="0" stopColor={lighter(left, 0.27)} /><stop offset="0.55" stopColor={left} /><stop offset="1" stopColor={darker(left, 0.74)} />
            </linearGradient>
            <linearGradient id={`${id}-g3`} gradientUnits="userSpaceOnUse" x1={LC_MARK_SPLIT} y1={h * 0.84} x2={w} y2={h * 0.6}>
              <stop offset="0" stopColor={darker(right, 0.27)} /><stop offset="0.45" stopColor={right} /><stop offset="1" stopColor={lighter(right, 0.33)} />
            </linearGradient>
            <filter id={`${id}-sh`} x="-30%" y="-20%" width="160%" height="150%">
              <feDropShadow dx="0" dy={h * 0.048} stdDeviation={h * 0.035} floodColor="#062B2A" floodOpacity="0.34" />
            </filter>
          </>
        )}
      </defs>
      <g filter={depth ? `url(#${id}-sh)` : undefined}>
        <path d={LC_MARK_LOOP} fill={depth ? `url(#${id}-g1)` : loop} fillRule="evenodd" />
        <path d={LC_MARK_WINGS} fill={depth ? `url(#${id}-g2)` : left} clipPath={`url(#${id}-l)`} />
        <path d={LC_MARK_WINGS} fill={depth ? `url(#${id}-g3)` : right} clipPath={`url(#${id}-r)`} />
      </g>
    </>
  );
}

/**
 * Biểu tượng Le Collection vector (giọt nước / chiếc lá). Mặc định bản ba sắc trên ô Teal (biểu tượng công ty theo quy chuẩn 2.0);
 * `tone` đổi bản màu: ba sắc trên nền sáng, vàng / trắng trên teal, teal, vàng, trắng, vàng trên đen. `colors` tô theo màu đơn vị.
 * Không đổi tỉ lệ. Mặc định phẳng, không hiệu ứng (bản in, trang khách, ô chọn cơ sở); `depth` là bản nổi khối không nền, chỉ dùng cho
 * logo thanh trên của PMS (anh HungLD yêu cầu 26/12), chỉ áp cho bản không có ô nền.
 */
export function BrandMark({ className, title = 'Le Collection', tone = 'tri-on-teal', colors, depth }: { className?: string; title?: string; tone?: MarkTone; colors?: { tile: string | null; fill: string }; depth?: boolean }) {
  const t = colors ? { tile: colors.tile, loop: colors.fill, left: colors.fill, right: colors.fill } : TONES[tone];
  const id = `lcm-${tone}-${(colors?.tile ?? '').replace('#', '')}${(colors?.fill ?? '').replace('#', '')}${depth ? '-d' : ''}`;
  // title rỗng: biểu tượng trang trí (tên đã có chữ bên cạnh), trình đọc màn hình bỏ qua
  const a11y = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true };
  if (!t.tile) {
    return (
      <svg viewBox={LC_MARK_VIEWBOX} {...a11y} className={cn('h-8 w-auto', depth && 'overflow-visible', className)}>
        <MarkParts id={id} loop={t.loop} left={t.left} right={t.right} depth={depth} />
      </svg>
    );
  }
  // Ô vuông 100 × 100: biểu tượng cao 68, căn giữa (vùng an toàn quanh biểu tượng ≥ 1 X)
  const s = 68 / LC_MARK_BOX.h;
  const tx = 50 - (LC_MARK_BOX.w * s) / 2;
  return (
    <svg viewBox="0 0 100 100" {...a11y} className={cn('h-8 w-auto', className)}>
      <rect width="100" height="100" rx="20" fill={t.tile} />
      <g transform={`translate(${tx} 16) scale(${s})`}>
        <MarkParts id={id} loop={t.loop} left={t.left} right={t.right} />
      </g>
    </svg>
  );
}

/** Biểu tượng theo màu đơn vị (ô màu nền đơn vị, biểu tượng màu chữ đơn vị); công ty và cơ sở chưa có bộ màu: ba sắc trên Teal */
export function UnitMark({ propertyId, className, title }: { propertyId?: string | null; className?: string; title?: string }) {
  const u = propertyId ? UNIT_BRANDS[propertyId] : undefined;
  if (!u) return <BrandMark className={className} title={title} />;
  return <BrandMark className={className} title={title ?? u.short} colors={{ tile: u.bg, fill: u.fg }} />;
}

/**
 * Logo đầy đủ (biểu tượng + tên) của cơ sở hoặc công ty. Mặc định bản dọc có nền màu đơn vị; `variant`:
 * horizontal (ngang có nền), light / lightHorizontal (trong suốt, cho nền sáng và giấy trắng), onDark (trong suốt, chữ sáng, cho nền tối).
 */
export function BrandLogo({ propertyId, name, className, variant = 'solid' }: { propertyId?: string | null; name?: string; className?: string; variant?: 'solid' | 'horizontal' | 'light' | 'lightHorizontal' | 'onDark' }) {
  const l = propertyLogo(propertyId);
  const a: Art = variant === 'solid' ? l : l[variant];
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={a.src} alt={name ?? 'Le Collection'} width={a.w} height={a.h} className={cn('h-auto rounded-xl', className)} style={variant === 'solid' || variant === 'horizontal' ? { backgroundColor: l.bg } : undefined} />;
}
