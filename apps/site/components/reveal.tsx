'use client';
import { useEffect, type RefObject } from 'react';

/**
 * Hiện dần khi cuộn tới (chuyển động 21/12), một lần cho mỗi phần tử có [data-reveal] trong khung `root`.
 * Chỉ đổi opacity + transform (không gây xô lệch bố cục). Phần tử đã nằm trong màn hình lúc tải giữ nguyên (không nháy,
 * không làm chậm LCP); máy bật giảm chuyển động hoặc không có IntersectionObserver thì không làm gì.
 * Xếp 3 nhịp: phần tử thứ i trễ (i % 3) × 80 ms.
 */
export function useReveal(root: RefObject<HTMLElement | null>, deps: unknown[] = []) {
  useEffect(() => {
    const box = root.current;
    if (!box || typeof IntersectionObserver === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const els = [...box.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-in)')];
    // Thẻ trong dải vuốt ngang (điện thoại) bị dải cắt nên không bao giờ "thấy": theo dõi chính dải đó, tới thì hiện cả hàng
    const groups = new Map<Element, HTMLElement[]>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { groups.get(e.target)?.forEach((el) => el.classList.add('is-in')); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -6% 0px' });
    els.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) { el.classList.add('is-in'); return; }
      const par = el.parentElement;
      const target = par && par.scrollWidth > par.clientWidth + 1 ? par : el;
      el.style.setProperty('--d', `${(i % 3) * 80}ms`);
      el.classList.add('lc-reveal');
      if (!groups.has(target)) { groups.set(target, []); io.observe(target); }
      groups.get(target)!.push(el);
    });
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
