'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { BarChart3, ChevronRight, Package, Search, Settings2, Sun, X } from 'lucide-react';
import { activeHref, groupItems, isActive, type NavGroup, type NavItem, type NavModule } from '@/lib/modules';
import { cn } from '@/lib/utils';

/**
 * Menu phân hệ theo sơ đồ duyệt 21/12: 3 nhóm cố định (Hằng ngày, Báo cáo, Thiết lập) có biểu tượng, số trang, thu gọn được;
 * "Công cụ mở rộng" ở cuối luôn thu gọn, tự mở khi đang ở một trang trong đó. Trang đang xem có nền nhạt và vạch màu phân hệ.
 * Dùng chung cho thanh bên máy tính và bảng menu điện thoại.
 */

/** Màu theo phân hệ: mục đang chọn (nền + chữ) và vạch bên trái / gạch chân */
export function accent(mod: string, href: string) {
  if (href.startsWith('/spa')) return { on: 'bg-module-spa-soft text-module-spa', bar: 'border-module-spa', fill: 'bg-module-spa', text: 'text-module-spa' };
  if (mod === 'POS') return { on: 'bg-module-fnb-soft text-module-fnb', bar: 'border-module-fnb', fill: 'bg-module-fnb', text: 'text-module-fnb' };
  if (mod === 'HK') return { on: 'bg-module-hk-soft text-module-hk', bar: 'border-module-hk', fill: 'bg-module-hk', text: 'text-module-hk' };
  return { on: 'bg-accent text-accent-foreground', bar: 'border-primary', fill: 'bg-primary', text: 'text-primary' };
}

const GROUP_ICON: Record<NavGroup, typeof Sun> = { daily: Sun, report: BarChart3, setup: Settings2, more: Package };
const STORE = 'lc.nav.closed';

/** Nhóm người dùng đã thu (máy nhớ). Đọc sau khi gắn để HTML máy chủ và trình duyệt khớp nhau. */
function useClosed(variant: 'side' | 'sheet') {
  const [saved, setSaved] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    try {
      setSaved(JSON.parse(window.localStorage.getItem(`${STORE}.${variant}`) ?? '{}'));
    } catch {
      setSaved({});
    }
  }, [variant]);
  const set = (key: string, closed: boolean) =>
    setSaved((s) => {
      const next = { ...(s ?? {}), [key]: closed };
      window.localStorage.setItem(`${STORE}.${variant}`, JSON.stringify(next));
      return next;
    });
  return { saved, set };
}

export function NavTree({ mod, path, here = true, variant, onPick }: { mod: NavModule; path: string; here?: boolean; variant: 'side' | 'sheet'; onPick?: () => void }) {
  const groups = groupItems(mod);
  const { saved, set } = useClosed(variant);
  const current = here ? activeHref(path, mod.items) : null;
  const isClosed = (g: NavGroup | null) => {
    if (!g) return false;
    const has = groups.find((x) => x.key === g)?.items.some((i) => isActive(path, i.href));
    if (has && here) return false; // đang ở trang trong nhóm: luôn mở
    const k = `${mod.key}:${g}`;
    if (saved && k in saved) return saved[k];
    if (g === 'more') return true;
    return variant === 'sheet' && g !== 'daily';
  };
  const row = variant === 'sheet' ? 'min-h-11 text-[0.9375rem]' : 'min-h-10 text-sm';
  return (
    <div className="space-y-1">
      {groups.map((g) => {
        const closed = isClosed(g.key);
        const Icon = g.key ? GROUP_ICON[g.key] : null;
        const id = `nav-${variant}-${mod.key}-${g.key ?? 'all'}`;
        const items = (
          <ul id={id} className={cn('animate-tide-in space-y-0.5 motion-reduce:animate-none', g.key === 'more' && 'pb-1')}>
            {g.items.map((i) => <NavRow key={i.href} item={i} mod={mod.key} on={i.href === current} cls={row} onPick={onPick} />)}
          </ul>
        );
        if (g.key === 'more')
          return (
            <div key="more" role="group" aria-label={`${g.label} (${g.items.length})`} className="mt-2 rounded-lg border border-dashed border-input">
              <button type="button" onClick={() => set(`${mod.key}:more`, !closed)} aria-expanded={!closed} aria-controls={id} className="flex min-h-10 w-full items-center gap-2 px-2.5 text-sm font-medium text-muted-foreground hover:text-foreground">
                <Package className="size-4 shrink-0" aria-hidden />
                <span className="flex-1 text-left">{g.label} ({g.items.length})</span>
                <ChevronRight className={cn('size-4 transition-transform duration-fast', !closed && 'rotate-90')} aria-hidden />
              </button>
              {!closed && <div className="px-1">{items}</div>}
            </div>
          );
        return (
          <div key={g.key ?? 'all'} role={g.label ? 'group' : undefined} aria-label={g.label ?? undefined} className={cn(g.label && 'border-t border-border/70 pt-1 first:border-t-0 first:pt-0')}>
            {g.label && Icon && (
              <button type="button" onClick={() => set(`${mod.key}:${g.key}`, !closed)} aria-expanded={!closed} aria-controls={id} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-xs font-semibold uppercase text-primary hover:bg-muted">
                <Icon className="size-4 shrink-0" aria-hidden />
                <span className="flex-1 whitespace-nowrap text-left">{g.label}</span>
                <span className="rounded-full bg-muted px-2 text-xs font-medium normal-case tracking-normal text-muted-foreground">{g.items.length}</span>
                <ChevronRight className={cn('size-4 text-muted-foreground transition-transform duration-fast', !closed && 'rotate-90')} aria-hidden />
              </button>
            )}
            {!closed && items}
          </div>
        );
      })}
    </div>
  );
}

function NavRow({ item: i, mod, on, cls, onPick }: { item: NavItem; mod: string; on: boolean; cls: string; onPick?: () => void }) {
  const a = accent(mod, i.href);
  return (
    <li>
      <Link href={i.href} title={i.label} onClick={onPick} aria-current={on ? 'page' : undefined} className={cn('relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5', cls, on ? cn(a.on, 'font-semibold') : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
        {on && <span className={cn('absolute inset-y-2 left-0 w-1 rounded-full', a.fill)} aria-hidden />}
        <i.icon className="size-4 shrink-0" aria-hidden />
        <span className="line-clamp-2 min-w-0 leading-tight [overflow-wrap:anywhere]">{i.label}</span>
      </Link>
    </li>
  );
}

/** Ô "Tìm trang": gõ vài chữ (không cần dấu) là lọc ra trang trong các phân hệ được thấy. */
export function NavSearch({ mods, path, onPick, className }: { mods: NavModule[]; path: string; onPick?: (mod: string) => void; className?: string }) {
  const [q, setQ] = useState('');
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const hits = useMemo(() => {
    const k = fold(q.trim());
    if (!k) return [];
    const seen = new Set<string>();
    return mods.flatMap((m) => m.items.map((i) => ({ m, i }))).filter(({ i }) => !seen.has(i.href) && (fold(i.label).includes(k) || i.href.includes(k)) && (seen.add(i.href), true)).slice(0, 12);
  }, [q, mods]);
  return (
    <div className={className}>
      <label className="relative block">
        <span className="sr-only">Tìm trang</span>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ('')} placeholder="Tìm trang…" className="h-10 w-full rounded-md border border-input bg-background pl-8 pr-8 text-sm" />
        {q && (
          <button type="button" onClick={() => setQ('')} aria-label="Xoá ô tìm" className="absolute right-1 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        )}
      </label>
      {q.trim() && (
        <ul className="mt-1 space-y-0.5" aria-label="Kết quả tìm trang">
          {hits.length === 0 && <li className="px-2.5 py-2 text-sm text-muted-foreground">Không có trang nào khớp</li>}
          {hits.map(({ m, i }) => (
            <li key={i.href}>
              <Link href={i.href} onClick={() => { setQ(''); onPick?.(m.key); }} aria-current={isActive(path, i.href) ? 'page' : undefined} className="flex min-h-10 items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-muted">
                <i.icon className={cn('size-4 shrink-0', m.tone)} aria-hidden />
                <span className="flex-1 truncate">{i.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{m.short}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
