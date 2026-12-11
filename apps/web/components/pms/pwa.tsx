'use client';
import { useEffect } from 'react';

/** Đăng ký service worker (chỉ bản chạy thật): cho phép cài như ứng dụng và hiện trang báo khi mất mạng. */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }, []);
  return null;
}
