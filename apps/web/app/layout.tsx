import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = { title: 'Le Collection PMS', description: 'Hệ thống quản lý chuỗi Le Collection' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="min-h-screen">
        <header className="flex items-center gap-6 bg-brand px-6 py-3 text-brand-fg">
          <Link href="/" className="font-semibold tracking-wide">Le Collection PMS</Link>
          <nav className="flex gap-4 text-sm opacity-90">
            <Link href="/tape-chart">Lịch phòng</Link>
            <Link href="/night-audit">Night Audit</Link>
          </nav>
        </header>
        <main className="p-6">{children}</main>
      </body>
    </html>
  );
}
