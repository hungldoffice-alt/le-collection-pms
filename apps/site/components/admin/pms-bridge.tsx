'use client';
import * as React from 'react';
import { useFormModified } from '@payloadcms/ui';

/**
 * Trang quản trị chạy trong khung (iframe) của module Website trong PMS. PMS ở địa chỉ khác nên không thấy được bên trong khung;
 * hai tín hiệu dưới đây báo ra ngoài, không kèm nội dung. PMS chỉ nhận từ đúng khung và đúng địa chỉ website
 * (apps/web/app/website/client.tsx). Mở ở thẻ riêng thì không gửi gì.
 */
type Msg = { type: 'lc-cms-activity' } | { type: 'lc-cms-dirty'; dirty: boolean };
const tell = (m: Msg) => {
  if (window.parent !== window) window.parent.postMessage(m, '*');
};

/** Có người đang thao tác: PMS không tính là máy bỏ không (tự đăng xuất sau 30 phút). Tối đa 10 giây báo một lần. */
export function PmsActivity({ children }: { children?: React.ReactNode }) {
  React.useEffect(() => {
    let last = 0;
    const ping = () => {
      const now = Date.now();
      if (now - last < 10_000) return;
      last = now;
      tell({ type: 'lc-cms-activity' });
    };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    evs.forEach((e) => window.addEventListener(e, ping, { passive: true }));
    return () => evs.forEach((e) => window.removeEventListener(e, ping));
  }, []);
  return <>{children}</>;
}

/** Bài đang sửa chưa lưu: PMS hỏi lại trước khi rời màn hình Website. */
export function PmsDirty() {
  const modified = useFormModified();
  React.useEffect(() => {
    tell({ type: 'lc-cms-dirty', dirty: modified });
    return () => tell({ type: 'lc-cms-dirty', dirty: false });
  }, [modified]);
  return null;
}
