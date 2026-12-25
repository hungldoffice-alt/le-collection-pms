import { TRI_COLOR_MARK } from '@lc/shared';
import { cn } from '@/lib/utils';
import { LC_MARK_BOX, LC_MARK_LOOP, LC_MARK_SPLIT, LC_MARK_WINGS } from './brand-mark-path';

/** Chiều dày khối (đơn vị gốc của file, biểu tượng cao 1487) và số lớp chồng để cạnh khối liền mạch */
const DEPTH = 90;
const LAYERS = 10;

const mix = (hex: string, to: 0 | 255, t: number) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + to * t).toString(16).padStart(2, '0')).join('')}`;

const { loop, left, right } = TRI_COLOR_MARK.light;
/** Mặt khối: sáng dần từ góc trên trái (y1 → y2), kết thúc ở đúng màu quy chuẩn. Thành khối: cùng màu, tối hơn. */
const PARTS = [
  { key: 'loop', d: LC_MARK_LOOP, color: loop, light: 0.32, dark: 0.5, y1: 0, y2: 1090 },
  { key: 'left', d: LC_MARK_WINGS, color: left, light: 0.28, dark: 0.5, y1: 750, y2: LC_MARK_BOX.h },
  { key: 'right', d: LC_MARK_WINGS, color: right, light: 0.2, dark: 0.42, y1: 750, y2: LC_MARK_BOX.h },
] as const;
const ID = 'lcm3d';
const clip = (key: string) => (key === 'loop' ? undefined : `url(#${ID}-${key})`);

/**
 * Biểu tượng ba sắc dạng khối, không ô nền (chủ đầu tư yêu cầu 26/12/2026): dùng cho thanh trên và biểu tượng thẻ trình duyệt.
 * Đường nét lấy nguyên từ `brand-mark-path.ts`, chỉ đùn thẳng xuống nên vẫn đối xứng. Bản in và trang khách giữ logo phẳng (`BrandMark`, `BrandLogo`).
 */
export function BrandMark3D({ className, title = 'Le Collection' }: { className?: string; title?: string }) {
  const a11y = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true };
  return (
    <svg viewBox={`0 0 ${LC_MARK_BOX.w} ${LC_MARK_BOX.h + DEPTH}`} {...a11y} className={cn('h-8 w-auto', className)}>
      <defs>
        <clipPath id={`${ID}-left`}><rect x="-10" y="-10" width={LC_MARK_SPLIT + 10} height={LC_MARK_BOX.h + 20} /></clipPath>
        <clipPath id={`${ID}-right`}><rect x={LC_MARK_SPLIT} y="-10" width={LC_MARK_BOX.w - LC_MARK_SPLIT + 10} height={LC_MARK_BOX.h + 20} /></clipPath>
        {PARTS.map((p) => (
          <linearGradient key={p.key} id={`${ID}-face-${p.key}`} gradientUnits="userSpaceOnUse" x1="150" y1={p.y1} x2="650" y2={p.y2}>
            <stop offset="0" stopColor={mix(p.color, 255, p.light)} />
            <stop offset="1" stopColor={p.color} />
          </linearGradient>
        ))}
        <g id={`${ID}-side`}>
          {PARTS.map((p) => <path key={p.key} d={p.d} fill={mix(p.color, 0, p.dark)} fillRule="evenodd" clipPath={clip(p.key)} />)}
        </g>
      </defs>
      {Array.from({ length: LAYERS }, (_, i) => <use key={i} href={`#${ID}-side`} y={(DEPTH * (LAYERS - i)) / LAYERS} />)}
      {PARTS.map((p) => <path key={p.key} d={p.d} fill={`url(#${ID}-face-${p.key})`} fillRule="evenodd" clipPath={clip(p.key)} />)}
    </svg>
  );
}
