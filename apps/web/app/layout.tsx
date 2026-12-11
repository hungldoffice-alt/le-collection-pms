import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro, Lora } from 'next/font/google';
import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { BottomNav, ModuleBar, PropertyStripe, TopNav } from '@/components/pms/app-shell';
import type { Me } from '@/lib/api';
import { api } from '@/lib/server-api';
import { TooltipProvider } from '@/components/ui/tooltip';
import { logoutAction } from './login/actions';
import './globals.css';

// Be Vietnam Pro: chữ giao diện, thiết kế cho tiếng Việt, chữ số đều. Lora: tiêu đề, nét boutique.
const sans = Be_Vietnam_Pro({ subsets: ['latin', 'vietnamese'], weight: ['400', '500', '600', '700'], variable: '--font-sans', display: 'swap' });
const display = Lora({ subsets: ['latin', 'vietnamese'], weight: ['500', '600', '700'], variable: '--font-display', display: 'swap' });

export const metadata: Metadata = { title: 'Le Collection PMS', description: 'Hệ thống quản lý chuỗi Le Collection', appleWebApp: { capable: true, title: 'Le Collection', statusBarStyle: 'black-translucent' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#17534F' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = cookies().get('lc_user')?.value;
  // Trang khách quét QR trong phòng: không có giao diện PMS
  if (headers().get('x-lc-guest') === '1') {
    return (
      <html lang="vi" className={`${sans.variable} ${display.variable}`}>
        <body className="min-h-dvh">{children}</body>
      </html>
    );
  }
  // Vai trò và quyền để menu chỉ hiện phân hệ dùng được (máy chủ API vẫn kiểm lại từng thao tác)
  const me = user ? await api<Me>('/auth/me').then((m) => ({ roles: m.roles, perms: m.perms }), () => null) : null;
  return (
    <html lang="vi" className={`${sans.variable} ${display.variable}`}>
      <body className="min-h-dvh">
        <TooltipProvider>
          <header className="sticky top-0 z-40 print:hidden bg-primary pt-[env(safe-area-inset-top)] text-primary-foreground">
            <div className="flex h-14 items-center gap-4 px-4 sm:px-6">
              <Link href="/" className="flex shrink-0 items-baseline gap-1.5">
                <span className="font-display text-lg font-semibold">Le Collection</span>
                <span className="text-xs text-white/60">PMS</span>
              </Link>
              {user && <TopNav me={me} />}
              {user && (
                <form action={logoutAction} className="ml-auto flex shrink-0 items-center gap-2 text-sm">
                  <span className="hidden max-w-40 truncate text-white/70 sm:inline">{user}</span>
                  <button type="submit" className="inline-flex size-10 items-center justify-center rounded-md text-white/80 hover:bg-white/10 hover:text-white sm:size-9" aria-label="Đăng xuất" title="Đăng xuất">
                    <LogOut className="size-4" />
                  </button>
                </form>
              )}
            </div>
            <PropertyStripe />
          </header>
          {user && <ModuleBar me={me} />}
          {/* Chừa chỗ cho thanh điều hướng đáy (60px) và thanh hành động (khi có) trên điện thoại */}
          <main className={user ? 'px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6 lg:pb-10 print:p-0' : 'px-4 py-6 sm:px-6'}>{children}</main>
          {user && <div className="print:hidden"><BottomNav me={me} /></div>}
        </TooltipProvider>
      </body>
    </html>
  );
}
