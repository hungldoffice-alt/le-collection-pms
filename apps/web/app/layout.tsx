import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { logoutAction } from './login/actions';
import './globals.css';

export const metadata: Metadata = { title: 'Le Collection PMS', description: 'Hệ thống quản lý chuỗi Le Collection' };
export const viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const user = cookies().get('lc_user')?.value;
  return (
    <html lang="vi">
      <body className="min-h-screen">
        <header className="flex flex-wrap items-center gap-x-6 gap-y-2 bg-brand px-4 py-3 text-brand-fg sm:px-6">
          <Link href="/" className="font-semibold tracking-wide">Le Collection PMS</Link>
          {user && (
            <nav className="flex flex-wrap gap-x-4 gap-y-1 whitespace-nowrap text-sm opacity-90">
            <Link href="/tape-chart">Lịch phòng</Link>
            <Link href="/night-audit">Night Audit</Link>
            <Link href="/hk">Buồng phòng</Link>
            <Link href="/spa">Spa</Link>
            <Link href="/fnb">Nhà hàng</Link>
            <Link href="/sc">Quỹ SC</Link>
            <Link href="/sales">Kinh doanh</Link>
            <Link href="/accounting">Kế toán</Link>
            <Link href="/residence">Lưu trú</Link>
            <Link href="/privacy">Dữ liệu khách</Link>
          </nav>
          )}
          {user && (
            <form action={logoutAction} className="ml-auto flex items-center gap-3 text-sm">
              <span className="hidden opacity-80 sm:inline">{user}</span>
              <button type="submit" className="rounded-md border border-white/30 px-2 py-0.5 hover:bg-white/10">Đăng xuất</button>
            </form>
          )}
        </header>
        <main className="p-4 sm:p-6">{children}</main>
      </body>
    </html>
  );
}
