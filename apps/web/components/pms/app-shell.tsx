'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChevronDown, Home, LayoutGrid, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Tooltip } from '@/components/ui/tooltip';
import { SIDEBAR_COOKIE } from '@/lib/property-pages';
import type { Me } from '@/lib/api';
import { activeModule, isActive, NAV_MODULES, visibleModules, type MenuAccess, type NavModule } from '@/lib/modules';
import { cn } from '@/lib/utils';

type Access = MenuAccess | null;
/** 4 mục hay dùng nhất nằm ở thanh đáy (vùng ngón cái); còn lại trong "Phân hệ". */
const BOTTOM = ['/front-desk', '/tape-chart', '/hk'];
const PREF = 'lc.module';

/** Phân hệ đang làm việc: nhớ lựa chọn gần nhất để trang dùng chung (vd Tình trạng phòng) giữ đúng thanh phân hệ */
function useModule(mods: NavModule[]) {
  const path = usePathname();
  const [pref, setPref] = useState<string | null>(null);
  useEffect(() => setPref(window.localStorage.getItem(PREF)), [path]);
  const choose = (key: string) => {
    window.localStorage.setItem(PREF, key);
    setPref(key);
  };
  return { path, active: activeModule(mods, path, pref), choose };
}

/** Dải 5 màu cơ sở dưới thanh đầu trang: chữ ký thị giác của chuỗi. */
export function PropertyStripe({ className }: { className?: string }) {
  return (
    <div className={cn('flex h-[3px]', className)} aria-hidden>
      <span className="flex-1 bg-property-boutique" /><span className="flex-1 bg-property-garden" /><span className="flex-1 bg-property-lodge" /><span className="flex-1 bg-property-jardin" /><span className="flex-1 bg-property-harmony" />
    </div>
  );
}

/**
 * Thanh bên trái trên máy tính (như Opera Cloud / Smile Web): mỗi phân hệ một nhóm, nhóm đang làm việc mở sẵn.
 * Thu gọn còn cột biểu tượng; lựa chọn nhớ trong cookie để lần sau mở trang không bị nhảy bố cục.
 */
export function Sidebar({ me, collapsed: initial }: { me: Access; collapsed: boolean }) {
  const mods = visibleModules(me);
  const { path, active, choose } = useModule(mods);
  const [collapsed, setCollapsed] = useState(initial);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.body.dataset.sidebar = next ? 'collapsed' : 'open';
    document.cookie = `${SIDEBAR_COOKIE}=${next ? 'collapsed' : 'open'}; path=/; max-age=31536000; samesite=lax`;
  };
  const isOpen = (key: string) => open[key] ?? active?.key === key;
  const row = 'flex min-h-9 items-center gap-3 rounded-md px-2.5 text-sm transition-colors';
  return (
    <aside className="lc-sidebar fixed bottom-0 left-0 top-[calc(3.5rem+3px+env(safe-area-inset-top))] z-30 hidden flex-col border-r bg-card print:hidden lg:flex" aria-label="Phân hệ">
      <nav className="flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden p-2 [scrollbar-width:thin]">
        <SideLink href="/" label="Tổng quan" icon={Home} on={path === '/'} collapsed={collapsed} className={row} />
        {mods.map((m) => {
          const Icon = m.icon;
          const here = active?.key === m.key;
          if (collapsed)
            return (
              <Tooltip key={m.key} content={m.label} side="right">
                  <Link href={m.items[0].href} onClick={() => choose(m.key)} aria-label={m.label} className={cn(row, 'justify-center px-0', here ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
                    <Icon className={cn('size-[18px] shrink-0', !here && m.tone)} />
                  </Link>
              </Tooltip>
            );
          return (
            <div key={m.key} className="pt-1">
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [m.key]: !isOpen(m.key) }))} aria-expanded={isOpen(m.key)} className={cn(row, 'w-full font-medium', here ? 'text-primary' : 'text-foreground hover:bg-muted')}>
                <Icon className={cn('size-[18px] shrink-0', m.tone)} />
                <span className="flex-1 truncate text-left">{m.label}</span>
                <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !isOpen(m.key) && '-rotate-90')} />
              </button>
              {isOpen(m.key) && (
                <ul className="mb-1 ml-[1.15rem] mt-0.5 space-y-0.5 border-l pl-2">
                  {m.items.map((i) => {
                    const on = isActive(path, i.href) && here;
                    return (
                      <li key={i.href}>
                        <Link href={i.href} onClick={() => choose(m.key)} aria-current={on ? 'page' : undefined} className={cn('flex min-h-8 items-center rounded-md px-2.5 text-sm', on ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
                          <span className="truncate">{i.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
      <button type="button" onClick={toggle} className={cn(row, 'm-2 text-muted-foreground hover:bg-muted hover:text-foreground', collapsed && 'justify-center px-0')} aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'} title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}>
        {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
        {!collapsed && <span>Thu gọn thanh bên</span>}
      </button>
    </aside>
  );
}

function SideLink({ href, label, icon: Icon, on, collapsed, className }: { href: string; label: string; icon: typeof Home; on: boolean; collapsed: boolean; className: string }) {
  const link = (
    <Link href={href} aria-current={on ? 'page' : undefined} aria-label={collapsed ? label : undefined} className={cn(className, collapsed && 'justify-center px-0', on ? 'bg-accent font-medium text-accent-foreground' : 'text-foreground hover:bg-muted')}>
      <Icon className="size-[18px] shrink-0" />
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip content={label} side="right">
      {link}
    </Tooltip>
  );
}

/** Thanh phân hệ dưới đầu trang: các màn hình của phân hệ đang mở, chuyển qua lại một chạm. */
export function ModuleBar({ me }: { me: Access }) {
  const mods = visibleModules(me);
  const { path, active, choose } = useModule(mods);
  if (!active) return null;
  const Icon = active.icon;
  return (
    <div className="border-b bg-card print:hidden lg:hidden">
      <div className="flex items-center gap-1 overflow-x-auto px-4 sm:px-6 [scrollbar-width:none]">
        <span className="mr-2 inline-flex shrink-0 items-center gap-1.5 py-2 text-xs font-semibold text-primary">
          <Icon className="size-4" />
          {active.label}
        </span>
        {active.items.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            onClick={() => choose(active.key)}
            aria-current={isActive(path, i.href) ? 'page' : undefined}
            className={cn('shrink-0 border-b-2 px-2.5 py-2.5 text-sm transition-colors', isActive(path, i.href) ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
          >
            {i.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Thanh điều hướng đáy cho điện thoại/máy tính bảng dọc: ô chạm 56px, có vùng an toàn của iPhone. */
export function BottomNav({ me }: { me: Access }) {
  const mods = visibleModules(me);
  const { path, choose } = useModule(mods);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const all = mods.flatMap((m) => m.items);
  const quick = [{ href: '/', label: 'Tổng quan', icon: Home }, ...BOTTOM.map((h) => all.find((i) => i.href === h)).filter((i): i is NonNullable<typeof i> => !!i)].slice(0, 4);
  const moreActive = !quick.some((n) => isActive(path, n.href));
  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Phân hệ">
          <button className="absolute inset-0 bg-lagoon-900/40" aria-label="Đóng" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[80dvh] animate-tide-in overflow-y-auto rounded-t-2xl bg-card pb-[calc(4.25rem+env(safe-area-inset-bottom))] pt-2 shadow-float">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-border" />
            {mods.map((m) => (
              <section key={m.key} className="px-3 pb-2">
                <h2 className="px-1 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{m.label}</h2>
                <div className="grid grid-cols-3 gap-1">
                  {m.items.map((n) => (
                    <Link key={n.href} href={n.href} onClick={() => choose(m.key)} className={cn('flex min-h-[4.25rem] flex-col items-center justify-center gap-1.5 rounded-xl px-1 text-center text-xs font-medium', isActive(path, n.href) ? 'bg-accent text-accent-foreground' : 'text-foreground active:bg-muted')}>
                      <n.icon className="size-5" />
                      {n.label}
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-50 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-card/85 lg:hidden" aria-label="Điều hướng chính">
        <div className="mx-auto grid h-[3.75rem] max-w-lg grid-cols-5">
          {quick.map((n) => {
            const on = isActive(path, n.href);
            return (
              <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined} className={cn('flex flex-col items-center justify-center gap-0.5 text-2xs font-medium', on ? 'text-primary' : 'text-muted-foreground')}>
                <span className={cn('flex h-7 w-12 items-center justify-center rounded-full transition-colors', on && 'bg-accent')}><n.icon className="size-5" /></span>
                {n.label}
              </Link>
            );
          })}
          {Array.from({ length: 4 - quick.length }).map((_, i) => <span key={i} />)}
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={cn('flex flex-col items-center justify-center gap-0.5 text-2xs font-medium', open || moreActive ? 'text-primary' : 'text-muted-foreground')}>
            <span className={cn('flex h-7 w-12 items-center justify-center rounded-full', (open || moreActive) && 'bg-accent')}>{open ? <X className="size-5" /> : <LayoutGrid className="size-5" />}</span>
            Phân hệ
          </button>
        </div>
      </nav>
    </>
  );
}

export { NAV_MODULES };
