import {
  BadgeCheck, BedDouble, Clock, Droplets, Flower2, Home, Image as ImageIcon, KeyRound, MapPin, Percent, QrCode,
  Sparkles, Tent, Trees, Users, Utensils, Waves, type LucideIcon,
} from 'lucide-react';

/** Biểu tượng dùng trong nội dung CMS, gọi theo tên. Tên lạ thì dùng Sparkles. */
const ICONS: Record<string, LucideIcon> = {
  'badge-check': BadgeCheck, 'bed-double': BedDouble, clock: Clock, droplets: Droplets, 'flower-2': Flower2, home: Home,
  image: ImageIcon, 'key-round': KeyRound, 'map-pin': MapPin, percent: Percent, 'qr-code': QrCode, sparkles: Sparkles,
  tent: Tent, trees: Trees, users: Users, utensils: Utensils, waves: Waves,
};

export function Icon({ name, className }: { name: string; className?: string }) {
  const C = ICONS[name] ?? Sparkles;
  return <C className={className} aria-hidden="true" />;
}
