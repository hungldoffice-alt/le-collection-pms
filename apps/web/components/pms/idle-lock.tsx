'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { logoutAction } from '@/app/login/actions';

/** Màn hình treo cố định (màn hình bếp) không tự đăng xuất */
const KIOSK = ['/kitchen'];
const MINUTES = Number(process.env.NEXT_PUBLIC_IDLE_LOCK_MINUTES ?? 30);
const WARN_SEC = 60;

/**
 * Tự đăng xuất khi máy bỏ không (mặc định 30 phút): quầy lễ tân, quầy bar dùng chung máy, tránh người khác thao tác
 * bằng tài khoản còn mở. Báo trước 60 giây, bấm hoặc gõ bất kỳ đâu để ở lại. 0 = tắt.
 */
export function IdleLock() {
  const path = usePathname();
  const last = useRef(Date.now());
  const [left, setLeft] = useState<number | null>(null);
  const off = !MINUTES || KIOSK.some((k) => path.startsWith(k));
  useEffect(() => {
    if (off) return;
    const bump = () => {
      last.current = Date.now();
      setLeft(null);
    };
    // lc:activity: đang thao tác trong khung quản trị website (iframe khác địa chỉ, trang này không thấy phím, chuột)
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'lc:activity'] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      const idle = (Date.now() - last.current) / 1000;
      const remain = Math.ceil(MINUTES * 60 - idle);
      if (remain <= 0) {
        clearInterval(t);
        void logoutAction();
      } else setLeft(remain <= WARN_SEC ? remain : null);
    }, 1000);
    return () => {
      clearInterval(t);
      evs.forEach((e) => window.removeEventListener(e, bump));
    };
  }, [off]);
  if (off || left === null) return null;
  return (
    <div role="alertdialog" aria-live="assertive" className="fixed inset-x-0 bottom-4 z-[100] mx-auto w-fit rounded-lg border bg-card px-4 py-3 text-sm shadow-lg print:hidden">
      Máy bỏ không quá lâu: tự đăng xuất sau <span className="font-semibold tabular-nums">{left}</span> giây. Bấm hoặc gõ phím bất kỳ để tiếp tục.
    </div>
  );
}
