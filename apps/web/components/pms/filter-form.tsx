'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { propertyParam } from '@/lib/property-pages';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

/**
 * Bộ lọc của trang (form GET): đổi ô chọn, ngày, ô tích là ra kết quả ngay, không cần nút "Xem". Ô gõ chữ, gõ số chờ ngừng gõ
 * 0,6 giây hoặc bấm Enter. Có "Xoá lọc" khi đường dẫn đang mang bộ lọc; xoá thì giữ cơ sở và các ô ẩn (tab, chế độ xem).
 * Chỉ dùng cho form lọc, không dùng cho form ghi dữ liệu.
 */
const PROPERTY_NAMES = new Set(['property', 'propertyId', 'pid']);
/** Ô ẩn thật (tab, view…), không tính ô ẩn mang giá trị của ô ngày dd/mm/yyyy */
const keptHidden = (el: Element) => el instanceof HTMLInputElement && el.type === 'hidden' && !el.parentElement?.querySelector('.lc-date-input');

export function FilterForm({ className, children, clearable = true, ...rest }: { className?: string; children: React.ReactNode; clearable?: boolean } & Pick<React.HTMLAttributes<HTMLFormElement>, 'aria-label' | 'id'>) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const applied = useRef<string | null>(null);
  const own = useRef(false);
  const first = useRef(true);
  const [gen, setGen] = useState(0);
  const [clearHref, setClearHref] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const query = () => {
    const q = new URLSearchParams();
    if (ref.current) for (const [k, v] of new FormData(ref.current)) if (typeof v === 'string' && v !== '') q.append(k, v);
    return q.toString();
  };
  const go = () => {
    window.clearTimeout(timer.current);
    const q = query();
    if (q === applied.current) return;
    applied.current = q;
    own.current = true;
    start(() => router.replace(`${path}${q ? `?${q}` : ''}`, { scroll: false }));
  };

  // Đường dẫn đổi từ nơi khác (Xoá lọc, nút lùi, thanh trên): dựng lại form để các ô nhận giá trị mới từ máy chủ
  useEffect(() => {
    if (first.current) first.current = false;
    else if (!own.current) setGen((g) => g + 1);
    own.current = false;
  }, [sp]);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    applied.current = query();
    const keep = new URLSearchParams();
    const names = new Set<string>();
    for (const el of Array.from(form.elements)) {
      const name = (el as HTMLInputElement).name;
      if (!name) continue;
      if (keptHidden(el)) keep.append(name, (el as HTMLInputElement).value);
      else if (!PROPERTY_NAMES.has(name)) names.add(name);
    }
    const param = propertyParam(path);
    const pid = param ? sp.get(param) : null;
    if (param && pid && !keep.has(param)) keep.set(param, pid);
    const active = [...names].some((n) => (sp.get(n) ?? '') !== '');
    setClearHref(clearable && active ? `${path}${keep.size ? `?${keep}` : ''}` : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gen, sp, path, clearable]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <form
      {...rest}
      key={gen}
      ref={ref}
      method="get"
      aria-busy={pending || undefined}
      className={cn(className, pending && 'opacity-70 transition-opacity')}
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
      onChange={(e) => {
        const t = e.target as HTMLElement;
        const typing = t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !t.classList.contains('lc-date-input') && ['text', 'search', 'number', 'tel', 'email'].includes(t.type));
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(go, typing ? 600 : 0);
      }}
    >
      {children}
      {clearHref && (
        <button type="button" className={cn(ui.link, 'shrink-0')} onClick={() => start(() => router.replace(clearHref, { scroll: false }))}>
          Xoá lọc
        </button>
      )}
    </form>
  );
}

/**
 * Ô chọn cơ sở trong trang: chỉ hiện khi thanh trên đang là "Tất cả cơ sở". Trang thanh trên điều khiển được và đường dẫn đã có
 * cơ sở thì thanh trên đang hiện đúng cơ sở đó, nên ở đây chỉ còn ô ẩn giữ giá trị. Cùng quy tắc với ChipsGate.
 */
export function PropertyGate({ name = 'property', children }: { name?: string; children: React.ReactNode }) {
  const path = usePathname();
  const sp = useSearchParams();
  const value = sp.get(name);
  if (propertyParam(path) === name && value) return <input type="hidden" name={name} value={value} />;
  return <>{children}</>;
}
