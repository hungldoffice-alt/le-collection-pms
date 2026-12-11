'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { Bell, Building2, CalendarDays, Check, ChevronDown, CornerDownLeft, LogOut, Plus, Search, UserRound } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { propertyStyle } from '@/components/pms/property';
import type { InboxItem, Me } from '@/lib/api';
import { canSee, QUICK_CREATE, visibleModules, type MenuAccess } from '@/lib/modules';
import { propertyParam } from '@/lib/property-pages';
import { cn } from '@/lib/utils';
import { logoutAction } from '@/app/login/actions';
import { inboxAction, searchAction, setPropertyAction, type SearchHit } from '@/app/shell-actions';

type Access = MenuAccess | null;
export interface ShellProperty {
  id: string;
  name: string;
  businessDate: string;
}

const btn = 'inline-flex h-11 items-center gap-1.5 rounded-md px-2.5 text-sm text-foreground/80 transition-colors hover:bg-muted hover:text-foreground';
const fmtDate = (d: string) => {
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y}`;
};

/**
 * Chọn cơ sở làm việc cho cả ứng dụng. Trang theo cơ sở đổi ngay sang cơ sở mới; trang khác chỉ ghi nhớ.
 * "Toàn chuỗi" chỉ có với tài khoản cấp chuỗi.
 */
/** wanted = cơ sở trên URL/cookie; khác cơ sở hợp lệ (tài khoản không được phân cơ sở đó) thì tự chuyển về cơ sở của mình. */
export function PropertySwitcher({ properties, current, chain, wanted = '' }: { properties: ShellProperty[]; current: string; chain: boolean; wanted?: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const cur = properties.find((p) => p.id === current) ?? null;
  const pick = (id: string) =>
    start(async () => {
      await setPropertyAction(id);
      const param = propertyParam(path);
      if (!param) return router.refresh();
      const q = new URLSearchParams(sp.toString());
      if (id) q.set(param, id);
      else q.delete(param);
      router.push(`${path}${q.size ? `?${q}` : ''}`);
    });
  useEffect(() => {
    if (wanted && current && wanted !== current) pick(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, current]);
  if (properties.length === 0) return null;
  const st = cur ? propertyStyle(cur.id) : null;
  // Chỉ làm ở một cơ sở: hiện tên cơ sở, không cần ô chọn
  if (!chain && properties.length === 1 && cur && st)
    return (
      <span className={cn(btn, 'pointer-events-none min-w-0 max-w-[11rem] sm:max-w-[16rem]')} aria-label="Cơ sở làm việc">
        <span className={cn('size-2.5 shrink-0 rounded-full ring-2 ring-white', st.dot)} aria-hidden />
        <span className="truncate">{st.short || cur.name}</span>
      </span>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(btn, 'min-w-0 max-w-[11rem] border border-border bg-card sm:max-w-[16rem]', pending && 'opacity-60')} aria-label="Chọn cơ sở làm việc">
        {st ? <span className={cn('size-2.5 shrink-0 rounded-full ring-2 ring-white', st.dot)} aria-hidden /> : <Building2 className="size-4 shrink-0" />}
        <span className="truncate">{cur ? propertyStyle(cur.id).short || cur.name : 'Toàn chuỗi'}</span>
        <ChevronDown className="size-3.5 shrink-0 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-64">
        <DropdownMenuLabel>Cơ sở làm việc</DropdownMenuLabel>
        {chain && (
          <DropdownMenuItem onSelect={() => pick('')} className="gap-2.5">
            <Building2 className="text-muted-foreground" />
            <span className="flex-1">Toàn chuỗi</span>
            {!cur && <Check className="text-primary" />}
          </DropdownMenuItem>
        )}
        {properties.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => pick(p.id)} className="gap-2.5">
            <span className={cn('size-2.5 rounded-full', propertyStyle(p.id).dot)} aria-hidden />
            <span className="flex-1">{p.name}</span>
            {cur?.id === p.id && <Check className="text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Ngày kinh doanh của cơ sở đang chọn (chỉ đổi sau Kiểm toán đêm), khác ngày lịch thì đổi màu nhắc. */
export function BusinessDate({ date: raw }: { date: string }) {
  const date = raw.slice(0, 10);
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const behind = date < today;
  return (
    <span className={cn('hidden h-7 items-center gap-1.5 rounded-full px-2.5 text-xs md:inline-flex', behind ? 'bg-warning/10 text-warning' : 'bg-muted text-muted-foreground')} title={behind ? 'Ngày kinh doanh chưa qua Kiểm toán đêm' : 'Ngày kinh doanh'}>
      <CalendarDays className="size-3.5" />
      <span className="tabular-nums">{fmtDate(date)}</span>
    </span>
  );
}

/** Nút "+ Mới": tạo nhanh các chứng từ hay dùng theo vai trò */
export function QuickCreate({ me }: { me: Access }) {
  const items = QUICK_CREATE.filter((i) => canSee(me, i));
  if (!items.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(btn, 'bg-primary px-3 text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground')} aria-label="Tạo mới">
        <Plus className="size-4" />
        <span className="hidden sm:inline">Mới</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel>Tạo nhanh</DropdownMenuLabel>
        {items.map(({ href, label, icon: Icon }) => (
          <DropdownMenuItem key={href} asChild>
            <Link href={href}>
              <Icon className="text-muted-foreground" />
              {label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Chuông việc cần làm: khách đến, yêu cầu, đánh giá thấp, đơn chờ duyệt... của các cơ sở đang xem. Làm mới mỗi phút. */
export function InboxBell({ propertyIds }: { propertyIds: string[] }) {
  const path = usePathname();
  const [items, setItems] = useState<(InboxItem & { propertyId: string })[] | null>(null);
  const key = propertyIds.join(',');
  const load = useCallback(() => {
    if (document.visibilityState === 'hidden') return;
    inboxAction(key ? key.split(',') : []).then(setItems, () => undefined);
  }, [key]);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, [load, path]);
  const total = items?.reduce((s, i) => s + i.count, 0) ?? 0;
  const many = propertyIds.length > 1;
  return (
    <DropdownMenu onOpenChange={(o) => o && load()}>
      <DropdownMenuTrigger className={cn(btn, 'relative w-9 justify-center px-0')} aria-label={total ? `Việc cần làm: ${total}` : 'Việc cần làm'}>
        <Bell className="size-[18px]" />
        {total > 0 && <span className="absolute right-0.5 top-0.5 min-w-[1.1rem] rounded-full bg-brand-secondary px-1 text-center text-[0.7rem] font-semibold leading-[1.1rem] text-white tabular-nums">{total > 99 ? '99+' : total}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Việc cần làm</DropdownMenuLabel>
        {items === null && <p className="px-2 py-3 text-sm text-muted-foreground">Đang tải...</p>}
        {items?.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">Không có việc nào đang chờ bạn.</p>}
        {items?.map((i) => (
          <DropdownMenuItem key={`${i.propertyId}-${i.key}`} asChild>
            <Link href={i.href} className="items-start gap-2.5 py-2">
              <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', i.tone === 'warn' ? 'bg-brand-gold' : 'bg-primary')} aria-hidden />
              <span className="flex-1">
                <span className="block leading-snug">{i.title}</span>
                {many && <span className="text-xs text-muted-foreground">{propertyStyle(i.propertyId).name}</span>}
              </span>
              <span className="rounded-full bg-muted px-2 text-xs font-semibold tabular-nums">{i.count}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Tài khoản: tên, trang của tôi, đăng xuất */
export function UserMenu({ name }: { name: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(btn, 'max-w-48')} aria-label="Tài khoản">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials(name)}</span>
        <span className="hidden truncate xl:inline">{name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuLabel className="text-sm text-foreground">{name}</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link href="/me">
            <UserRound className="text-muted-foreground" />
            Của tôi: ca, chấm công, phiếu lương
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form action={logoutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut className="text-muted-foreground" />
              Đăng xuất
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function initials(name: string) {
  const w = name.trim().split(/\s+/);
  return ((w.length > 1 ? w[w.length - 2][0] : '') + (w[w.length - 1]?.[0] ?? '')).toUpperCase();
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

interface Cmd {
  id: string;
  group: string;
  label: string;
  hint?: string;
  href: string;
}

/**
 * Bảng lệnh Ctrl+K (⌘K trên Mac): đi tới màn hình, tạo nhanh, tìm đặt phòng theo mã/tên khách/số phòng và hồ sơ khách.
 * Gõ không dấu vẫn tìm được ("dat phong" ra "Đặt phòng").
 */
export function CommandPalette({ me, propertyId }: { me: Access; propertyId: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!open) {
      setQ('');
      setHits([]);
    }
  }, [open]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return setHits([]);
    const t = window.setTimeout(() => searchAction(term, propertyId).then(setHits, () => setHits([])), 250);
    return () => window.clearTimeout(t);
  }, [q, propertyId]);

  const base = useMemo<Cmd[]>(() => {
    const seen = new Set<string>();
    const nav: Cmd[] = [];
    for (const m of visibleModules(me))
      for (const i of m.items) {
        if (seen.has(i.href)) continue;
        seen.add(i.href);
        nav.push({ id: `nav:${i.href}`, group: 'Đi tới', label: i.label, hint: m.label, href: i.href });
      }
    const create = QUICK_CREATE.filter((i) => canSee(me, i)).map((i) => ({ id: `new:${i.href}`, group: 'Tạo mới', label: i.label, href: i.href }));
    return [{ id: 'nav:/', group: 'Đi tới', label: 'Tổng quan', href: '/' }, ...nav, ...create];
  }, [me]);

  const cmds = useMemo<Cmd[]>(() => {
    const f = fold(q.trim());
    const local = f ? base.filter((c) => fold(`${c.label} ${c.hint ?? ''}`).includes(f)) : base;
    const remote = hits.map((h) => ({ id: `${h.kind}:${h.id}`, group: h.kind === 'reservation' ? 'Đặt phòng' : 'Khách hàng', label: h.title, hint: h.subtitle, href: h.href }));
    return [...remote, ...local].slice(0, 40);
  }, [q, base, hits]);
  useEffect(() => setSel(0), [q, hits]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const go = (c?: Cmd) => {
    if (!c) return;
    setOpen(false);
    router.push(c.href);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, cmds.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(cmds[sel]);
    }
  };

  let last = '';
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(btn, 'w-9 justify-center px-0 lg:w-64 lg:justify-start lg:border lg:border-border lg:bg-secondary lg:px-3 lg:text-muted-foreground')} aria-label="Tìm kiếm và lệnh nhanh">
        <Search className="size-4 shrink-0" />
        <span className="hidden flex-1 truncate whitespace-nowrap text-left lg:inline">Tìm kiếm nhanh</span>
        <kbd className="hidden rounded border border-border bg-card px-1.5 font-sans text-[0.65rem] lg:inline">Ctrl K</kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-0 p-0 sm:top-[15%] sm:max-w-xl sm:translate-y-0">
          <DialogTitle className="sr-only">Tìm kiếm và lệnh nhanh</DialogTitle>
          <div className="flex items-center gap-2 border-b px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKey}
              placeholder="Mã đặt phòng, tên khách, số phòng hoặc tên màn hình"
              className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              aria-label="Tìm kiếm"
              role="combobox"
              aria-expanded
              aria-controls="lc-cmd-list"
              aria-activedescendant={cmds[sel] ? `lc-cmd-${sel}` : undefined}
            />
          </div>
          <div ref={listRef} id="lc-cmd-list" role="listbox" className="max-h-[min(60dvh,26rem)] overflow-y-auto p-2">
            {cmds.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Không tìm thấy. Thử mã đặt phòng hoặc tên khách khác.</p>}
            {cmds.map((c, i) => {
              const head = c.group !== last ? c.group : null;
              last = c.group;
              return (
                <div key={c.id}>
                  {head && <div className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">{head}</div>}
                  <button
                    type="button"
                    id={`lc-cmd-${i}`}
                    data-idx={i}
                    role="option"
                    aria-selected={i === sel}
                    onMouseMove={() => setSel(i)}
                    onClick={() => go(c)}
                    className={cn('flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm', i === sel && 'bg-accent text-accent-foreground')}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{c.label}</span>
                      {c.hint && <span className="block truncate text-xs text-muted-foreground">{c.hint}</span>}
                    </span>
                    {i === sel && <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" />}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="hidden items-center gap-4 border-t px-4 py-2 text-xs text-muted-foreground sm:flex">
            <span>↑ ↓ chọn</span>
            <span>Enter mở</span>
            <span>Esc đóng</span>
            {!propertyId && <span className="ml-auto">Chọn một cơ sở để tìm cả đặt phòng</span>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
