import Link from 'next/link';
import { BedDouble, CalendarRange, Flower2, Sparkles } from 'lucide-react';
import { PageHeader } from '@/components/pms/layout';
import { propertyStyle } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { type Property } from '@/lib/api';
import { dmy } from '@/lib/format';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';

/** Trang chủ toàn chuỗi: mỗi cơ sở một thẻ mang màu nhận diện, lối tắt tới việc hay làm nhất. */
export default async function Home() {
  let props: Property[] = [];
  let err = '';
  try {
    props = await api<Property[]>('/properties');
  } catch (e) {
    err = (e as Error).message;
  }
  return (
    <div className="space-y-5">
      <PageHeader title="Toàn chuỗi" description="Năm cơ sở tại Phú Quốc. Chọn một cơ sở để mở lịch phòng, buồng phòng hoặc lịch spa." />
      {err && <Alert variant="destructive" title="Không kết nối được máy chủ API">{err}</Alert>}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {props.map((p) => {
          const s = propertyStyle(p.id);
          const spa = p.kind === 'SPA';
          const links = spa
            ? [{ href: `/spa?property=${p.id}`, label: 'Lịch spa', icon: Flower2 }]
            : [
                { href: `/tape-chart?property=${p.id}`, label: 'Lịch phòng', icon: CalendarRange },
                { href: `/hk?property=${p.id}`, label: 'Buồng phòng', icon: BedDouble },
              ];
          return (
            <li key={p.id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
              <div className={cn('h-1.5', s.dot)} aria-hidden />
              <div className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className={cn('text-xs font-medium', s.text)}>{spa ? 'Spa & Wellness' : 'Lưu trú'}</div>
                  <div className="mt-0.5 font-display text-lg font-semibold leading-snug">{p.name}</div>
                  <div className="mt-1 text-sm text-muted-foreground">Ngày kinh doanh {dmy(p.businessDate)}</div>
                </div>
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-full', s.soft, s.text)}>
                  {spa ? <Sparkles className="size-5" /> : <BedDouble className="size-5" />}
                </span>
              </div>
              <div className="grid grid-flow-col border-t">
                {links.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className="flex h-12 items-center justify-center gap-2 border-l text-sm font-medium first:border-l-0 hover:bg-muted">
                    <Icon className="size-4 text-muted-foreground" />
                    {label}
                  </Link>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
