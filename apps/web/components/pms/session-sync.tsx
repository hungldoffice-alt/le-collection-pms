'use client';
import { useEffect } from 'react';

const KEY = 'lc_session_user';

/**
 * Đồng bộ tài khoản giữa các tab: đăng nhập tài khoản khác hoặc đăng xuất ở một tab thì các tab PMS còn mở
 * tự tải lại, để menu và nút bấm theo đúng tài khoản mới (trước đây tab cũ giữ menu của tài khoản trước).
 * userId = null ở trang đăng nhập.
 */
export function SessionSync({ userId }: { userId: string | null }) {
  useEffect(() => {
    const mine = userId ?? '';
    try {
      if (window.localStorage.getItem(KEY) !== mine) window.localStorage.setItem(KEY, mine);
    } catch {
      return;
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY || e.newValue === null || e.newValue === mine) return;
      window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId]);
  return null;
}
