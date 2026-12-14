'use client';
import { useEffect } from 'react';

/** Đăng ký service worker của app khách (chỉ trên https hoặc localhost). */
export function SwRegister() {
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }, []);
  return null;
}
