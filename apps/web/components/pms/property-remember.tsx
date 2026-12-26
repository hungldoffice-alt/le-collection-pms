'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PROPERTY_COOKIE, propertyParam } from '@/lib/property-pages';
import { ui } from '@/lib/ui';

/** Ghi nhớ ngay trên trình duyệt (cookie không httpOnly): không gọi máy chủ nên không làm tải lại trang, không nuốt mất lần bấm kế tiếp */
const remember = (id: string) => {
  document.cookie = `${PROPERTY_COOKIE}=${id}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
};
const savedNow = () => document.cookie.split('; ').find((c) => c.startsWith(`${PROPERTY_COOKIE}=`))?.slice(PROPERTY_COOKIE.length + 1) ?? '';

/**
 * Cơ sở đang chọn chỉ đổi khi người dùng chủ động (chính sách chọn cơ sở 26/12/2026).
 *
 * Trước đây middleware ghi nhớ cơ sở cho mọi yêu cầu GET có ?property=, kể cả yêu cầu Next tự tải trước các liên kết trên trang,
 * nên tài khoản nhiều cơ sở bị đổi cơ sở mà không bấm gì. Nay việc ghi nhớ làm ở đây, tức chỉ khi trang thật sự được mở trên màn hình:
 * - bấm thẻ / liên kết của cơ sở khác, hoặc mở liên kết người khác gửi: ghi nhớ, và chỉ khi cơ sở đó nằm trong danh sách máy chủ trả cho tài khoản này;
 * - tải lại trang, bấm lùi / tiến: trang vẫn làm việc ở cơ sở trên địa chỉ của nó, không đổi lựa chọn chung;
 * - tab khác đã chuyển cơ sở: hiện dải nhắc, không tự nhảy.
 */
export function PropertyRemember({ properties }: { properties: { id: string; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const param = propertyParam(path);
  const here = param ? sp.get(param) ?? '' : '';
  const allowed = properties.some((p) => p.id === here);
  const first = useRef(true);
  const [other, setOther] = useState('');
  const [dismissed, setDismissed] = useState('');
  const name = (id: string) => properties.find((p) => p.id === id)?.name ?? id;

  useEffect(() => {
    const initial = first.current;
    first.current = false;
    if (!here || !allowed) return setOther('');
    const saved = savedNow();
    if (saved === here) return setOther('');
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    // Tải lại, lùi / tiến không phải là chọn cơ sở: giữ nguyên lựa chọn chung, chỉ nhắc khi nó đang là một cơ sở khác
    if (initial && (nav?.type === 'reload' || nav?.type === 'back_forward')) return setOther(properties.some((p) => p.id === saved) ? saved : '');
    setOther('');
    remember(here);
  }, [here, allowed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quay lại tab này sau khi tab khác đã chuyển cơ sở: nhắc, không tự đổi
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible' || !here || !allowed) return;
      const saved = savedNow();
      setOther(saved && saved !== here && properties.some((p) => p.id === saved) ? saved : '');
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [here, allowed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Liên kết dẫn đến cơ sở tài khoản không được phân công: trang đã tự mở cơ sở được phép, ở đây nói rõ để người dùng không tưởng nhầm số liệu
  if (here && param && !allowed && properties.length > 0 && dismissed !== here) {
    return (
      <div role="status" data-testid="property-denied" className="fixed inset-x-2 top-16 z-40 mx-auto flex w-fit max-w-[calc(100vw-1rem)] flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-card px-3 py-2 text-sm shadow-md print:hidden">
        <span>Liên kết này dẫn đến một cơ sở mà tài khoản của bạn không được phân công. Trang đang hiện cơ sở bạn được làm việc.</span>
        <button type="button" className={ui.small} onClick={() => setDismissed(here)}>Đã hiểu</button>
      </div>
    );
  }
  if (!other || !here || !param) return null;
  const go = () => {
    const q = new URLSearchParams(sp.toString());
    q.set(param, other);
    setOther('');
    router.push(`${path}?${q}`);
  };
  const keep = () => {
    remember(here);
    setOther('');
  };
  return (
    <div role="status" data-testid="property-notice" className="fixed inset-x-2 top-16 z-40 mx-auto flex w-fit max-w-[calc(100vw-1rem)] flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-card px-3 py-2 text-sm shadow-md print:hidden">
      <span>
        Trang này đang làm việc ở <b>{name(here)}</b>. Cơ sở đang chọn ở tab khác là <b>{name(other)}</b>.
      </span>
      <button type="button" className={ui.small} onClick={keep}>Tiếp tục ở {name(here)}</button>
      <button type="button" className={ui.small} onClick={go}>Chuyển trang này sang {name(other)}</button>
    </div>
  );
}
