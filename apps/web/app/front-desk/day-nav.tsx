'use client';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { addDays } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { buttonVariants } from '@/components/ui/button';

/** Chọn ngày ở Quầy lễ tân: lùi, tới một ngày hoặc chọn trên lịch, đổi là xem ngay (không cần nút Xem). */
export function DayNav({ property, tab, date, today }: { property: string; tab: string; date: string; today: string }) {
  const router = useRouter();
  const href = (d: string) => `/front-desk?${new URLSearchParams({ property, tab, ...(d === today ? {} : { date: d }) })}`;
  const step = buttonVariants({ variant: 'outline', size: 'icon' });
  return (
    <div className="flex items-center gap-2 text-sm">
      <Link className={step} href={href(addDays(date, -1))} aria-label="Ngày trước"><ChevronLeft /></Link>
      <div className="min-w-0 flex-1 sm:w-[10.5rem] sm:flex-none">
        <label className="sr-only" htmlFor="fd-date">Ngày</label>
        <DateInput key={date} id="fd-date" defaultValue={date} onChange={(e) => { if (e.target.value && e.target.value !== date) router.push(href(e.target.value)); }} className="h-11 w-full rounded-md border border-input bg-card px-2" />
      </div>
      <Link className={step} href={href(addDays(date, 1))} aria-label="Ngày sau"><ChevronRight /></Link>
      {date !== today && <Link className={buttonVariants({ variant: 'outline' })} href={href(today)}>Hôm nay</Link>}
    </div>
  );
}
