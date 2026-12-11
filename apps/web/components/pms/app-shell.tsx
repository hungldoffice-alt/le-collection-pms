'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Users, ChevronDown, DoorOpen, Package, BedDouble, ConciergeBell, Send, BookOpen, Briefcase, CalendarRange, Flower2, HandCoins, Home, LayoutGrid, MoonStar, Palette, PartyPopper, ShieldCheck, Sparkles, UtensilsCrossed, X, ReceiptText, BarChart3, ClipboardList, MessageSquareText, Tag, Gift, Landmark, FileSpreadsheet, Armchair, IdCard, UserRound, Wallet } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export const NAV = [
  { href: '/', label: 'Tổng quan', icon: Home },
  { href: '/front-desk', label: 'Lễ tân', icon: ConciergeBell },
  { href: '/tape-chart', label: 'Lịch phòng', icon: CalendarRange },
  { href: '/hotel-status', label: 'Tình trạng phòng', icon: DoorOpen },
  { href: '/reservations', label: 'Đặt phòng', icon: ClipboardList },
  { href: '/guests', label: 'Khách hàng', icon: Users },
  { href: '/dashboard', label: 'Báo cáo', icon: BarChart3 },
  { href: '/hk', label: 'Buồng phòng', icon: Sparkles },
  { href: '/requests', label: 'Yêu cầu khách', icon: MessageSquareText },
  { href: '/fnb', label: 'Nhà hàng', icon: UtensilsCrossed },
  { href: '/spa', label: 'Spa', icon: Flower2 },
  { href: '/mice', label: 'Sự kiện', icon: PartyPopper },
  { href: '/night-audit', label: 'Night Audit', icon: MoonStar },
  { href: '/sales', label: 'Kinh doanh', icon: Briefcase },
  { href: '/rates', label: 'Giá', icon: Tag },
  { href: '/guest-services', label: 'Dịch vụ khách', icon: Gift },
  { href: '/messages', label: 'Tin nhắn khách', icon: Send },
  { href: '/hr', label: 'Nhân sự', icon: IdCard },
  { href: '/payroll', label: 'Bảng lương', icon: Wallet },
  { href: '/me', label: 'Của tôi', icon: UserRound },
  { href: '/sc', label: 'Quỹ SC', icon: HandCoins },
  { href: '/inventory', label: 'Kho', icon: Package },
  { href: '/assets', label: 'Tài sản', icon: Armchair },
  { href: '/accounting', label: 'Kế toán', icon: BookOpen },
  { href: '/ar', label: 'Công nợ', icon: Landmark },
  { href: '/reports', label: 'Báo cáo chung', icon: FileSpreadsheet },
  { href: '/residence', label: 'Lưu trú', icon: BedDouble },
  { href: '/invoices', label: 'Hoá đơn', icon: ReceiptText },
  { href: '/privacy', label: 'Dữ liệu khách', icon: ShieldCheck },
  { href: '/styleguide', label: 'Giao diện', icon: Palette },
] as const;
/** 4 mục hay dùng nhất nằm ở thanh đáy (vùng ngón cái); còn lại trong "Thêm". */
const BOTTOM = ['/', '/front-desk', '/tape-chart', '/hk'];

const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));

/** Dải 5 màu cơ sở dưới thanh đầu trang: chữ ký thị giác của chuỗi. */
export function PropertyStripe({ className }: { className?: string }) {
  return (
    <div className={cn('flex h-[3px]', className)} aria-hidden>
      <span className="flex-1 bg-property-boutique" /><span className="flex-1 bg-property-garden" /><span className="flex-1 bg-property-lodge" /><span className="flex-1 bg-property-jardin" /><span className="flex-1 bg-property-harmony" />
    </div>
  );
}

/** Desktop: 7 mục vận hành hằng ngày hiện thẳng, phần còn lại (kế toán, pháp lý, cấu hình) gom vào "Thêm". */
const TOP_DIRECT = 8;
export function TopNav() {
  const path = usePathname();
  const direct = NAV.slice(0, TOP_DIRECT);
  const more = NAV.slice(TOP_DIRECT);
  const moreActive = more.find((n) => isActive(path, n.href));
  const item = 'whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm text-white/75 transition-colors hover:bg-white/10 hover:text-white';
  return (
    <nav className="hidden min-w-0 flex-1 items-center gap-0.5 lg:flex">
      {direct.map((n) => (
        <Link key={n.href} href={n.href} aria-current={isActive(path, n.href) ? 'page' : undefined} className={cn(item, isActive(path, n.href) && 'bg-white/10 text-white')}>
          {n.label}
        </Link>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(item, 'inline-flex items-center gap-1', moreActive && 'bg-white/10 text-white')}>
          {moreActive ? moreActive.label : 'Thêm'}
          <ChevronDown className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {more.map(({ href, label, icon: Icon }) => (
            <DropdownMenuItem key={href} asChild>
              <Link href={href} className={cn('gap-2', isActive(path, href) && 'font-medium text-primary')}>
                <Icon className="size-4 text-muted-foreground" />
                {label}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

/** Thanh điều hướng đáy cho điện thoại/máy tính bảng dọc: ô chạm 56px, có vùng an toàn của iPhone. */
export function BottomNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const more = NAV.filter((n) => !BOTTOM.includes(n.href));
  const moreActive = more.some((n) => isActive(path, n.href));
  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Tất cả chức năng">
          <button className="absolute inset-0 bg-lagoon-900/40" aria-label="Đóng" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 animate-tide-in rounded-t-2xl bg-card pb-[calc(4.25rem+env(safe-area-inset-bottom))] pt-2 shadow-float">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-border" />
            <div className="grid grid-cols-3 gap-1 px-3">
              {more.map((n) => (
                <Link key={n.href} href={n.href} className={cn('flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-xl text-xs font-medium', isActive(path, n.href) ? 'bg-accent text-accent-foreground' : 'text-foreground active:bg-muted')}>
                  <n.icon className="size-5" />
                  {n.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-50 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-card/85 lg:hidden" aria-label="Điều hướng chính">
        <div className="mx-auto grid h-[3.75rem] max-w-lg grid-cols-5">
          {NAV.filter((n) => BOTTOM.includes(n.href)).map((n) => {
            const on = isActive(path, n.href);
            return (
              <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined} className={cn('flex flex-col items-center justify-center gap-0.5 text-2xs font-medium', on ? 'text-primary' : 'text-muted-foreground')}>
                <span className={cn('flex h-7 w-12 items-center justify-center rounded-full transition-colors', on && 'bg-accent')}><n.icon className="size-5" /></span>
                {n.label}
              </Link>
            );
          })}
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={cn('flex flex-col items-center justify-center gap-0.5 text-2xs font-medium', open || moreActive ? 'text-primary' : 'text-muted-foreground')}>
            <span className={cn('flex h-7 w-12 items-center justify-center rounded-full', (open || moreActive) && 'bg-accent')}>{open ? <X className="size-5" /> : <LayoutGrid className="size-5" />}</span>
            Thêm
          </button>
        </div>
      </nav>
    </>
  );
}

