'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { propertyParam } from '@/lib/property-pages';

/**
 * Rà UX 21/12: trang theo cơ sở có hai chỗ chọn cơ sở (ô "Cơ sở làm việc" trên thanh trên và hàng chip trong trang).
 * Trang mà ô thanh trên đã đổi được tham số ?property= (và URL đã có cơ sở, nên ô thanh trên hiện đúng cơ sở) thì ẩn hàng chip, chỉ còn một chỗ chọn.
 */
export function ChipsGate({ viaProperty, children }: { viaProperty: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const sp = useSearchParams();
  if (viaProperty && propertyParam(path) === 'property' && sp.get('property')) return null;
  return <>{children}</>;
}
