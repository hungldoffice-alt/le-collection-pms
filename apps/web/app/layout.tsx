import type { Metadata, Viewport } from 'next';
import { IdleLock } from '@/components/pms/idle-lock';
import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Suspense } from 'react';
import { fmtDateTime, hasRooms, resolveTheme, THEME_COLOR, THEME_COOKIE, themePref } from '@lc/shared';
import { BottomNav, ModuleBar, PropertyStripe, Sidebar } from '@/components/pms/app-shell';
import { BrandMark } from '@/components/pms/brand';
import { CopilotButton } from '@/components/pms/copilot';
import { BusinessDate, CommandPalette, InboxBell, PropertySwitcher, QuickCreate, UserMenu, type ShellProperty } from '@/components/pms/topbar';
import type { Me } from '@/lib/api';
import { PropertyRemember } from '@/components/pms/property-remember';
import { PROPERTY_COOKIE, SIDEBAR_COOKIE } from '@/lib/property-pages';
import { isStaffView } from '@/lib/modules';
import { StaffHomeButton } from '@/components/pms/staff-home';
import { api } from '@/lib/server-api';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AccessProvider } from '@/components/pms/access';
import { ConfirmProvider } from '@/components/pms/confirm';
import { FeedbackProvider } from '@/components/pms/feedback';
import { UnsavedGuard } from '@/components/pms/unsaved';
import { PwaRegister } from '@/components/pms/pwa';
import { PropertyGate } from '@/components/pms/property-gate';
import { SessionSync } from '@/components/pms/session-sync';
import { WhatsNew } from '@/components/pms/whats-new';
import { MaintenanceBanner } from '@/components/pms/maintenance-banner';
import { ShellA11y } from '@/components/pms/shell-a11y';
import { DemoBanner, demoMode } from '@/components/pms/demo-banner';
import { ThemeClock } from '@/components/pms/theme-clock';
import { maintenanceStatusAction } from './shell-actions';
import { LATEST_RELEASE, unseen } from '@/lib/release-notes';
// Quy chuẩn thương hiệu 2.0: chỉ Montserrat (SemiBold 600 tiêu đề, Medium 500 nhãn, Regular 400 nội dung, Bold 700 số điện thoại).
// Phông đóng gói sẵn trong bản build (fontsource, OFL): không tải từ Google khi build nên build trên CI hay máy chủ không có mạng vẫn chạy;
// trình duyệt chỉ tải phần chữ cần (unicode-range).
import '@fontsource-variable/montserrat/wght.css';
import './globals.css';


export const metadata: Metadata = { title: 'Le Collection PMS', description: 'Hệ thống quản lý chuỗi Le Collection', appleWebApp: { capable: true, title: 'Le Collection', statusBarStyle: 'default' }, icons: { icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }], apple: '/icons/apple-touch-icon.png' } };
/**
 * Màu thanh trình duyệt trên điện thoại đi theo nền trang: sáng ban ngày, tối buổi tối (giờ Việt Nam) hoặc theo lựa chọn ghim của máy.
 * Trang khách và bản in xem trước luôn sáng.
 */
export async function generateViewport(): Promise<Viewport> {
  const h = await headers();
  const plain = h.get('x-lc-guest') === '1' || h.get('x-lc-embed') === '1' || h.get('x-lc-public') === '1';
  const mode = plain ? 'light' : resolveTheme(themePref((await cookies()).get(THEME_COOKIE)?.value));
  return { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: THEME_COLOR[mode] };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = (await cookies()).get('lc_user')?.value;
  // Trang khách quét QR trong phòng: không có giao diện PMS
  if ((await headers()).get('x-lc-guest') === '1') {
    return (
      <html lang="vi">
        <body className="min-h-dvh">{children}</body>
      </html>
    );
  }
  // Bản in mở trong cửa sổ xem trước (iframe ?embed=1): chỉ nội dung bản in, không thanh trên, menu, "Có gì mới", khoá màn hình
  if (user && (await headers()).get('x-lc-embed') === '1') {
    return (
      <html lang="vi">
        <body className="lc-embed min-h-dvh bg-muted/40">
          <TooltipProvider>
            <FeedbackProvider>
              <ConfirmProvider>
                <main className="px-3 py-4 sm:px-6 print:p-0">{children}</main>
              </ConfirmProvider>
            </FeedbackProvider>
          </TooltipProvider>
        </body>
      </html>
    );
  }
  // Vai trò và quyền để menu chỉ hiện phân hệ dùng được (máy chủ API vẫn kiểm lại từng thao tác)
  const [full, props, release, maintenance] = user
    ? await Promise.all([
        api<Me>('/auth/me').catch(() => null),
        api<ShellProperty[]>('/properties').catch(() => [] as ShellProperty[]),
        api<{ lastSeen: string | null }>('/auth/me/release').catch(() => null),
        maintenanceStatusAction(),
      ])
    : [null, [] as ShellProperty[], null, null];
  // "Có gì mới" sau mỗi lần cập nhật máy: chỉ khi đọc được trạng thái đã xem (lỗi mạng thì không làm phiền)
  const fresh = full && release ? unseen(release.lastSeen, full.roles.map((r) => r.role)) : [];
  // Cơ sở làm việc: tài khoản cấp chuỗi thấy mọi cơ sở và chọn được "Toàn chuỗi"; còn lại chỉ cơ sở được phân
  const chain = !!full?.roles.some((r) => r.propertyId === null);
  const mine = chain ? props : props.filter((p) => full?.roles.some((r) => r.propertyId === p.id));
  const wanted = (await headers()).get('x-lc-property') ?? (await cookies()).get(PROPERTY_COOKIE)?.value ?? '';
  const current = mine.find((p) => p.id === wanted) ?? (chain ? null : mine[0] ?? null);
  // Menu, nút + Mới, Ctrl+K chỉ hiện việc tài khoản làm được tại cơ sở đang chọn
  const me = full ? { roles: full.roles, perms: full.perms, pid: current?.id ?? null, sites: mine.map((p) => ({ id: p.id, kind: p.kind })) } : null;
  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === 'collapsed';
  // Nhân viên: không thanh bên, thanh phân hệ ngang, thanh đáy; mở việc từ màn hình chính dạng ô lớn
  const staff = isStaffView(full);
  const nav = !!user && !staff;
  const demo = demoMode();
  // Giao diện sáng ban ngày, tối buổi tối theo giờ Việt Nam (máy có thể ghim ở menu tài khoản). Máy chủ gắn sẵn lớp `dark` nên trang không
  // chớp sáng rồi mới tối; ThemeClock giữ cho trang đang mở đổi đúng mốc. Trang khách và bản in xem trước (hai nhánh trên) luôn sáng.
  const themeChoice = themePref((await cookies()).get(THEME_COOKIE)?.value);
  const now = Date.now();
  // Trang đặt phòng (/book) và trang thanh toán QR (/pay) là trang của khách dù dùng chung khung này: luôn sáng như các trang khách khác
  const themed = (await headers()).get('x-lc-public') !== '1';
  return (
    <html lang="vi" className={themed && resolveTheme(themeChoice, now) === 'dark' ? 'dark' : undefined}>
      <body className="min-h-dvh" data-sidebar={nav ? (collapsed ? 'collapsed' : 'open') : undefined} data-staff={staff ? '' : undefined}>
        <TooltipProvider>
        <AccessProvider value={me}>
        <FeedbackProvider>
          <ConfirmProvider>
          {/* Chưa đọc được tài khoản (lỗi mạng) thì không đồng bộ, tránh tải lại nhầm các tab khác */}
          {(!user || full) && <SessionSync userId={user ? full?.id ?? null : null} />}
          {user && <IdleLock />}
          {user && <UnsavedGuard />}
          {user && fresh.length > 0 && <WhatsNew notes={fresh} latest={LATEST_RELEASE} />}
          {/* WCAG 2.4.1: bỏ qua thanh trên và menu (trước đây phải bấm Tab hơn 30 lần mới tới nội dung) */}
          <a href="#noi-dung" className="sr-only z-[80] rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3 print:hidden">Bỏ qua menu, tới nội dung chính</a>
          <ShellA11y />
          <header data-lc-header className="sticky top-0 z-40 border-b border-border bg-card/80 pt-[env(safe-area-inset-top)] text-foreground backdrop-blur-md print:hidden">
            {demo && <DemoBanner />}
            <div className="flex h-14 items-center gap-1.5 px-3 sm:gap-2 sm:px-4">
              <Link href="/" className="mr-1 flex shrink-0 items-center gap-2 lg:w-[13.5rem]">
                {/* Logo ba sắc: bộ màu nền sáng ban ngày, bộ màu nền tối (Ngà, Vàng sáng, San hô sáng) của quy chuẩn 2.0 khi giao diện tối */}
                <BrandMark tone="tri" depth className="h-9 dark:hidden" />
                <BrandMark tone="tri-dark" depth className="hidden h-9 dark:block" />
                {/* Biểu tượng + tên: chữ tên không đứng một mình; tên in hoa Montserrat SemiBold như logo */}
                <span className="hidden whitespace-nowrap text-[13px] font-semibold uppercase tracking-[0.06em] text-primary sm:inline">Le Collection</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">PMS</span>
              </Link>
              {user && (
                <>
                  <Suspense>
                    <PropertySwitcher properties={mine} current={current?.id ?? ''} chain={chain} wanted={wanted} />
                    <PropertyRemember properties={mine.map((p) => ({ id: p.id, name: p.name }))} />
                  </Suspense>
                  {current && <BusinessDate properties={mine} current={current} />}
                  <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
                    {staff && <StaffHomeButton />}
                    <CommandPalette me={me} propertyId={current?.id ?? null} searchIn={(current ? [current] : mine).filter((p) => !p.kind || hasRooms(p.kind)).map(({ id, name, businessDate }) => ({ id, name, businessDate }))} />
                    <CopilotButton propertyId={current?.id ?? null} />
                    <QuickCreate me={me} propertyId={current?.id ?? null} chainWide={!current && mine.length > 1} />
                    <InboxBell propertyIds={(current ? [current] : mine).map((p) => p.id)} />
                    <UserMenu name={user} theme={themeChoice} />
                  </div>
                </>
              )}
            </div>
            <PropertyStripe />
            {user && <MaintenanceBanner initial={maintenance} />}
            {full?.acting?.length ? (
              <div role="status" className="border-t border-warning/40 bg-warning/10 px-4 py-1 text-xs">
                Đang dùng quyền thay: {full.acting.map((a) => `${a.positionName} đến ${fmtDateTime(a.endsAt)}`).join('; ')}. Mọi thao tác được ghi nhật ký dưới tên của anh/chị.
              </div>
            ) : null}
          </header>
          {nav && <Sidebar me={me} collapsed={collapsed} />}
          <div className={user ? 'lc-main' : undefined}>
            {nav && <ModuleBar me={me} />}
            {/* Chừa chỗ cho thanh điều hướng đáy (60px) và thanh hành động (khi có) trên điện thoại */}
            <main id="noi-dung" tabIndex={-1} className={cn('outline-none', staff ? 'mx-auto max-w-screen-2xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pb-10 sm:pt-6 print:p-0' : user ? 'px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6 lg:pb-10 print:p-0' : 'px-4 py-6 sm:px-6')}>{user ? <PropertyGate properties={mine} current={current?.id ?? ''}>{children}</PropertyGate> : children}</main>
          </div>
          {nav && <div className="print:hidden"><BottomNav me={me} /></div>}
          </ConfirmProvider>
        </FeedbackProvider>
        </AccessProvider>
        </TooltipProvider>
        {themed && <ThemeClock serverNow={now} />}
        <PwaRegister />
      </body>
    </html>
  );
}
