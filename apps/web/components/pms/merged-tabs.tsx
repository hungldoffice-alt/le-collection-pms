import { CloudLightning, CloudRainWind, Radar, Star } from 'lucide-react';
import { LinkTabs } from '@/components/ui/link-tabs';
import type { Me } from '@/lib/api';
import { canSee, type NavItem } from '@/lib/modules';

/**
 * Rà giao diện 13/12: hai màn hình gộp chung một mục menu. Mỗi màn hình giữ đường dẫn cũ, đầu trang có tab qua lại;
 * tab chỉ hiện khi tài khoản mở được màn hình đó (cùng quy tắc vai trò / quyền như menu).
 */
const GROUPS: Record<'reputation' | 'disruption', NavItem[]> = {
  reputation: [
    { href: '/reviews', label: 'Đánh giá khách', icon: Star, roles: ['FRONT_OFFICE', 'MANAGER', 'SALES', 'VIEWER'] },
    { href: '/reviews/hub', label: 'Trung tâm danh tiếng', icon: Radar, roles: ['FRONT_OFFICE', 'MANAGER', 'SALES', 'VIEWER'] },
  ],
  disruption: [
    { href: '/force-majeure', label: 'Bất khả kháng', icon: CloudLightning, roles: ['FRONT_OFFICE', 'MANAGER', 'ACCOUNTANT'] },
    { href: '/business-interruption', label: 'Bản tin bão, mất điện, thiệt hại', icon: CloudRainWind, roles: ['FRONT_OFFICE', 'MANAGER', 'ACCOUNTANT'], perm: 'BI.DISRUPTION' },
  ],
};

export function MergedTabs({ me, group, active, property }: { me: Me; group: keyof typeof GROUPS; active: string; property?: string }) {
  const items = GROUPS[group].filter((i) => i.href === active || canSee(me, i, property ?? null));
  if (items.length < 2) return null;
  return <LinkTabs active={active} items={items.map((i) => ({ key: i.href, label: i.label, href: property ? `${i.href}?property=${encodeURIComponent(property)}` : i.href }))} />;
}
