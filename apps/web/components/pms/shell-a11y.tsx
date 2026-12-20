'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { pageLabel } from '@/lib/modules';

const APP = 'Le Collection PMS';

/**
 * Rà UX 21/12 (chuẩn WCAG 2.4.2, 1.4.10):
 * - Tên tab trình duyệt theo tiêu đề H1 của trang (trước đây 172/185 trang cùng tên "Le Collection PMS", mở nhiều tab không phân biệt được).
 *   Trang chưa có H1 thì lấy tên mục menu. Trình đọc màn hình đọc tên này khi chuyển trang.
 * - Đo chiều cao thanh trên (có dải bảo trì, đào tạo, quyền thay) vào biến --lc-header-h để thanh bên không bị đè.
 */
export function ShellA11y() {
  const path = usePathname();

  useEffect(() => {
    const header = document.querySelector<HTMLElement>('[data-lc-header]');
    if (!header) return;
    const set = () => document.documentElement.style.setProperty('--lc-header-h', `${header.getBoundingClientRect().height}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const main = document.getElementById('noi-dung');
    const apply = () => {
      const h1 = main?.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim();
      const name = h1 || (path === '/' ? 'Tổng quan' : pageLabel(path));
      const want = name ? `${name} · ${APP}` : APP;
      if (document.title !== want) document.title = want;
    };
    apply();
    // Trang tải dần (Suspense) hoặc Next đặt lại tiêu đề sau khi chuyển trang: theo dõi thêm vài giây
    const mo = new MutationObserver(apply);
    if (main) mo.observe(main, { childList: true, subtree: true, characterData: true });
    const head = document.querySelector('title');
    if (head) mo.observe(head, { childList: true, characterData: true, subtree: true });
    const stop = setTimeout(() => mo.disconnect(), 4000);
    return () => { clearTimeout(stop); mo.disconnect(); };
  }, [path]);

  return null;
}
