'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { setPropertyAction } from '@/app/shell-actions';
import { buttonVariants } from '@/components/ui/button';
import { propertyFits, propertyParam } from '@/lib/property-pages';
import { cn } from '@/lib/utils';
import { EmptyState } from './layout';
import { propertyStyle } from './property';

/**
 * Cơ sở đang chọn không có phòng mà mở trang phòng (vd Le Harmony mở Lịch phòng): trước đây trang lặng lẽ hiện cơ sở khác
 * trong khi thanh trên vẫn ghi Le Harmony. Giờ nói rõ và cho chọn cơ sở ngay tại chỗ.
 */
export function PropertyGate({ properties, current, children }: { properties: { id: string; name: string; kind?: string }[]; current: string; children: React.ReactNode }) {
  const path = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const [pending, start] = useTransition();
  const cur = properties.find((p) => p.id === current);
  const param = propertyParam(path);
  if (!cur || !param || propertyFits(path, cur)) return <>{children}</>;
  const fit = properties.filter((p) => propertyFits(path, p));
  if (fit.length < 2) return <>{children}</>;
  const open = (id: string) =>
    start(async () => {
      await setPropertyAction(id);
      const q = new URLSearchParams(sp.toString());
      q.set(param, id);
      router.push(`${path}?${q}`);
    });
  return (
    <EmptyState
      heading
      title={`${propertyStyle(cur.id).short || cur.name} không có phòng lưu trú`}
      description="Màn hình này chỉ dùng cho cơ sở có phòng. Chọn cơ sở muốn xem:"
      action={
        <div className="flex flex-wrap justify-center gap-2">
          {fit.map((p) => (
            <button key={p.id} type="button" disabled={pending} onClick={() => open(p.id)} className={cn(buttonVariants({ variant: 'outline' }), 'gap-2')}>
              <span className={cn('size-2.5 rounded-full', propertyStyle(p.id).dot)} aria-hidden />
              {propertyStyle(p.id).short || p.name}
            </button>
          ))}
        </div>
      }
    />
  );
}
