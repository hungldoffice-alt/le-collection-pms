'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutGrid } from 'lucide-react';

/** Giao diện nhân viên: nút về màn hình chính trên thanh đầu trang (thay cho thanh bên, thanh phân hệ, thanh đáy). Ẩn khi đang ở màn hình chính. */
export function StaffHomeButton() {
  const path = usePathname();
  if (path === '/') return null;
  return (
    <Link href="/" className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:px-4" aria-label="Về màn hình chính">
      <LayoutGrid className="size-[18px]" />
      <span className="hidden sm:inline">Màn hình chính</span>
    </Link>
  );
}
