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

  // Bảng rộng hơn khung (cuộn ngang): cho bàn phím vào được vùng cuộn và đặt tên vùng (WCAG 2.1.1, axe scrollable-region-focusable)
  useEffect(() => {
    const main = document.getElementById('noi-dung');
    if (!main) return;
    const apply = () => {
      const strips = new Set<HTMLElement>();
      for (const st of Array.from(main.querySelectorAll<HTMLElement>('.lc-stat'))) if (st.parentElement) strips.add(st.parentElement);
      for (const box of [...Array.from(main.querySelectorAll<HTMLElement>('.scroll-table, .overflow-x-auto, .overflow-auto')), ...strips]) {
        const strip = strips.has(box);
        if (!strip && !box.querySelector('table')) continue;
        const wide = box.scrollWidth > box.clientWidth + 1;
        if (wide && !box.hasAttribute('tabindex')) {
          box.tabIndex = 0;
          box.dataset.lcScroll = '1';
          // role="group": có tên để trình đọc màn hình đọc, không thêm mốc điều hướng trùng tên trên cùng trang
          if (!box.hasAttribute('role')) box.setAttribute('role', 'group');
          if (!box.hasAttribute('aria-label') && !box.hasAttribute('aria-labelledby')) {
            const cap = box.querySelector('caption')?.textContent?.trim();
            box.setAttribute('aria-label', strip ? 'Các chỉ số, cuộn ngang được' : cap ? `Bảng ${cap}, cuộn ngang được` : 'Bảng cuộn ngang được');
          }
        } else if (!wide && box.dataset.lcScroll) {
          box.removeAttribute('tabindex');
          delete box.dataset.lcScroll;
        }
      }
    };
    apply();
    const t1 = setTimeout(apply, 600);
    const t2 = setTimeout(apply, 2500);
    window.addEventListener('resize', apply);
    return () => { clearTimeout(t1); clearTimeout(t2); window.removeEventListener('resize', apply); };
  }, [path]);

  return null;
}
