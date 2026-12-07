import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { logoutAction } from './login/actions';
import './globals.css';

export const metadata: Metadata = { title: 'Le Collection PMS', description: 'Hệ thống quản lý chuỗi Le Collection' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const user = cookies().get('lc_user')?.value;
  return (
    <html lang="vi">
      <body className="min-h-screen">
        <header className="flex items-center gap-6 bg-brand px-6 py-3 text-brand-fg">
          <Link href="/" className="font-semibold tracking-wide">Le Collection PMS</Link>
          {user && (
            <nav className="flex gap-4 text-sm opacity-90">
            <Link href="/tape-chart">Lịch phòng</Link>
            <Link href="/night-audit">Night Audit</Link>
          </nav>
          )}
          {user && (
            <form action={logoutAction} className="ml-auto flex items-center gap-3 text-sm">
              <span className="opacity-80">{user}</span>
              <button type="submit" className="rounded-md border border-white/30 px-2 py-0.5 hover:bg-white/10">Đăng xuất</button>
            </form>
          )}
        </header>
        <main className="p-6">{children}</main>
      </body>
    </html>
  );
}
