'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { propertyParam } from '@/lib/property-pages';

/**
 * Sơ đồ menu 21/12: chip chọn cơ sở trong trang chỉ hiện khi ô cơ sở trên thanh trên đang là "Tất cả cơ sở".
 * Trang mà ô thanh trên điều khiển được (propertyParam) và URL đã có cơ sở (middleware gắn cơ sở đang chọn vào URL) thì
 * thanh trên đang hiện đúng cơ sở đó: ẩn hàng chip, chỉ còn một chỗ chọn. Trang thanh trên không điều khiển được thì giữ chip.
 */
export function ChipsGate({ sample, children }: { sample: string; children: React.ReactNode }) {
  const path = usePathname();
  const sp = useSearchParams();
  const param = propertyParam(path);
  if (param && new RegExp(`[?&]${param}=`).test(sample) && sp.get(param)) return null;
  return <>{children}</>;
}
