'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { BedDouble, Bell, Building2, CalendarDays, Check, ChevronDown, CornerDownLeft, History, LayoutGrid, Loader2, LogOut, Plus, Search, ShieldCheck, Sparkles, UserRound, GraduationCap } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { propertyStyle } from '@/components/pms/property';
import { UnitMark } from '@/components/pms/brand';
import { StatusBadge } from '@/components/pms/status';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { checkIn } from '@/app/reservations/actions';
import { CheckOutDialog } from '@/components/pms/checkout-form';
import type { InboxItem, Me } from '@/lib/api';
import { canSee, QUICK_CREATE, visibleModules, type MenuAccess } from '@/lib/modules';
import { propertyParam, shownProperty } from '@/lib/property-pages';
import { cn } from '@/lib/utils';
import { ALERT_CATEGORIES, ALERT_CATEGORY_LABEL, nightAuditLagDays, PROPERTY_SEARCH_TAG, type ThemePref } from '@lc/shared';
import { ThemeMenu } from '@/components/pms/theme-clock';
import { logoutAction } from '@/app/login/actions';
import { inboxAction, searchAction, setPropertyAction, type SearchHit } from '@/app/shell-actions';

type Access = MenuAccess | null;
export interface ShellProperty {
  id: string;
  name: string;
  businessDate: string;
  kind?: string;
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
  const cur = shownProperty(path, properties, properties.find((p) => p.id === current) ?? null);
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
        <span className={cn('size-2.5 shrink-0 rounded-full ring-2 ring-card', st.dot)} aria-hidden />
        <span className="line-clamp-2 text-left text-xs leading-tight sm:line-clamp-1 sm:text-sm">{st.short || cur.name}</span>
      </span>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(btn, 'min-w-0 max-w-[11rem] border border-border bg-card sm:max-w-[16rem]', pending && 'opacity-60')} aria-label="Chọn cơ sở làm việc">
        {st ? <span className={cn('size-2.5 shrink-0 rounded-full ring-2 ring-card', st.dot)} aria-hidden /> : <Building2 className="size-4 shrink-0" />}
        <span className="line-clamp-2 text-left text-xs leading-tight sm:line-clamp-1 sm:text-sm">{cur ? propertyStyle(cur.id).short || cur.name : 'Tất cả cơ sở'}</span>
        <ChevronDown className="size-3.5 shrink-0 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-64">
        <DropdownMenuLabel>Cơ sở làm việc</DropdownMenuLabel>
        {chain && (
          <DropdownMenuItem onSelect={() => pick('')} className="gap-2.5">
            <Building2 className="text-muted-foreground" />
            <span className="flex-1">Tất cả cơ sở</span>
            {!cur && <Check className="text-primary" />}
          </DropdownMenuItem>
        )}
        {properties.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => pick(p.id)} className="gap-2.5">
            <UnitMark propertyId={p.id} title="" className="!size-7 shrink-0" />
            <span className="flex-1">{p.name}</span>
            {cur?.id === p.id && <Check className="text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Ngày kinh doanh của cơ sở đang chọn (chỉ đổi sau Kiểm toán đêm), khác ngày lịch thì đổi màu nhắc. */
export function BusinessDate({ properties, current }: { properties: ShellProperty[]; current: ShellProperty }) {
  const date = (shownProperty(usePathname(), properties, current) ?? current).businessDate.slice(0, 10);
  // Tính sau khi trang đã hiện (không dùng giờ lúc dựng trang trên máy chủ, tránh lệch giao diện)
  const [lag, setLag] = useState(0);
  useEffect(() => setLag(nightAuditLagDays(date)), [date]);
  return (
    <span className={cn('hidden h-7 items-center gap-1.5 rounded-full px-2.5 text-xs md:inline-flex', lag ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')} title={lag ? `Trễ Kiểm toán đêm ${lag} ngày` : 'Ngày kinh doanh'}>
      <CalendarDays className="size-3.5" />
      <span className="tabular-nums">{fmtDate(date)}</span>
      {lag > 0 && <span className="font-medium">· trễ {lag} ngày</span>}
    </span>
  );
}

/** Nút "+ Mới": tạo nhanh các chứng từ hay dùng theo vai trò */
export function QuickCreate({ me, propertyId = null, chainWide = false }: { me: Access; propertyId?: string | null; chainWide?: boolean }) {
  const items = QUICK_CREATE.filter((i) => canSee(me, i));
  if (!items.length) return null;
  const st = propertyId ? propertyStyle(propertyId) : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(btn, 'bg-primary px-3 text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground')} aria-label="Tạo mới">
        <Plus className="size-4" />
        <span className="hidden sm:inline">Mới</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel>Tạo nhanh</DropdownMenuLabel>
        {/* Rà giao diện 13/12: nói rõ chứng từ sẽ tạo cho cơ sở nào để không nhập nhầm cơ sở */}
        <div className={cn('mx-1 mb-1 flex items-center gap-2 rounded-md px-2 py-1.5 text-xs', st ? cn(st.soft, 'text-foreground') : 'bg-warning/10 text-warning')}>
          {st && propertyId ? (
            <>
              <span className={cn('size-2.5 shrink-0 rounded-full', st.dot)} aria-hidden />
              <span>Tạo cho <span className="font-semibold">{st.name}</span></span>
            </>
          ) : (
            <span>{chainWide ? 'Đang xem tất cả cơ sở: chọn cơ sở ở bước sau' : 'Chọn cơ sở ở bước sau'}</span>
          )}
        </div>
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
  const urgent = items?.some((i) => i.category === 'URGENT') ?? false;
  const many = propertyIds.length > 1;
  return (
    <DropdownMenu onOpenChange={(o) => o && load()}>
      <DropdownMenuTrigger className={cn(btn, 'relative w-9 justify-center px-0')} aria-label={total ? `Việc cần làm: ${total}` : 'Việc cần làm'}>
        <Bell className="size-[18px]" />
        {total > 0 && <span className={cn('absolute right-0.5 top-0.5 min-w-[1.25rem] rounded-full px-1 text-center text-2xs font-semibold leading-[1.25rem] tabular-nums', urgent ? 'bg-destructive text-destructive-foreground' : 'bg-brand-secondary text-primary-foreground')}>{total > 99 ? '99+' : total}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Việc cần làm</DropdownMenuLabel>
        {items === null && <p className="px-2 py-3 text-sm text-muted-foreground">Đang tải...</p>}
        {items?.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">Không có việc nào đang chờ bạn.</p>}
        {/* Rà giao diện 13/12: chia nhóm Khẩn cấp / Vận hành / Hệ thống; mục cấp chuỗi (sự cố kết nối) chỉ hiện một lần */}
        {items && ALERT_CATEGORIES.map((cat) => {
          let chainShown = false;
          const list = items.filter((i) => (i.category ?? (i.tone === 'warn' ? 'URGENT' : 'OPS')) === cat).filter((i) => {
            if (i.key !== 'integration') return true;
            if (chainShown) return false;
            chainShown = true;
            return true;
          });
          if (!list.length) return null;
          return (
            <div key={cat} role="group" aria-label={ALERT_CATEGORY_LABEL[cat]}>
              <div className={cn('px-2 pb-0.5 pt-2 text-2xs font-semibold', cat === 'URGENT' ? 'text-destructive' : 'text-muted-foreground')}>{ALERT_CATEGORY_LABEL[cat]}</div>
              {list.map((i) => (
                <DropdownMenuItem key={`${i.propertyId}-${i.key}`} asChild>
                  <Link href={i.href} className="items-start gap-2.5 py-2">
                    <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', cat === 'URGENT' ? 'bg-destructive' : i.tone === 'warn' ? 'bg-brand-gold' : 'bg-primary')} aria-hidden />
                    <span className="flex-1">
                      <span className="block leading-snug">{i.title}</span>
                      {many && i.key !== 'integration' && <span className="text-xs text-muted-foreground">{propertyStyle(i.propertyId).name}</span>}
                    </span>
                    <span className={cn('rounded-full px-2 text-xs font-semibold tabular-nums', cat === 'URGENT' ? 'bg-destructive/10 text-destructive' : 'bg-muted')}>{i.count}</span>
                  </Link>
                </DropdownMenuItem>
              ))}
            </div>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Tài khoản: tên, trang của tôi, đăng xuất */
export function UserMenu({ name, theme }: { name: string; theme: ThemePref }) {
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
        <DropdownMenuItem asChild>
          <Link href="/me/access">
            <ShieldCheck className="text-muted-foreground" />
            Quyền của tôi
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/start">
            <GraduationCap className="text-muted-foreground" />
            Bắt đầu: bài hướng dẫn
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/whats-new">
            <Sparkles className="text-muted-foreground" />
            Có gì mới
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <ThemeMenu initial={theme} />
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

/** Tô đậm phần chữ khớp (so không dấu, không phân biệt hoa thường) */
function Mark({ text, q }: { text: string; q: string }) {
  const f = fold(q.trim());
  if (f.length < 1) return <>{text}</>;
  const chars = [...text];
  const folded = chars.map((c) => fold(c));
  const joined = folded.join('');
  const at = joined.indexOf(f);
  if (at < 0) return <>{text}</>;
  // Đổi vị trí trong chuỗi đã bỏ dấu về vị trí ký tự gốc
  let pos = 0, start = -1, end = chars.length;
  for (let k = 0; k < chars.length; k++) {
    if (start < 0 && pos >= at) start = k;
    pos += folded[k].length;
    if (pos >= at + f.length) { end = k + 1; break; }
  }
  if (start < 0) return <>{text}</>;
  return (
    <>
      {chars.slice(0, start).join('')}
      <mark className="rounded-sm bg-brand-gold/30 px-0.5 text-inherit">{chars.slice(start, end).join('')}</mark>
      {chars.slice(end).join('')}
    </>
  );
}

type Kind = 'recent' | 'create' | 'nav' | 'reservation' | 'guest';
interface Cmd {
  id: string;
  kind: Kind;
  group: string;
  label: string;
  hint?: string;
  href: string;
  hit?: SearchHit;
}
const KIND_ICON: Record<Kind, typeof Search> = { recent: History, create: Plus, nav: LayoutGrid, reservation: BedDouble, guest: UserRound };
const SCOPES = [
  { key: 'all', label: 'Tất cả' },
  { key: 'reservation', label: 'Đặt phòng' },
  { key: 'guest', label: 'Khách' },
  { key: 'nav', label: 'Màn hình' },
] as const;
type Scope = (typeof SCOPES)[number]['key'];
const RECENT_KEY = 'lc_recent_search';
const dmShort = (d?: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');

function readRecent(): Cmd[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as Cmd[];
    return Array.isArray(v) ? v.slice(0, 6) : [];
  } catch {
    return [];
  }
}
function pushRecent(c: Cmd) {
  try {
    const keep = { id: c.id, kind: c.kind === 'recent' ? (c.hit ? c.hit.kind : 'nav') : c.kind, group: 'Gần đây', label: c.label, hint: c.hint, href: c.href, hit: c.hit } as Cmd;
    const list = [keep, ...readRecent().filter((x) => x.href !== c.href)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* trình duyệt chặn lưu: bỏ qua */
  }
}

/**
 * Bảng lệnh Ctrl+K (⌘K trên Mac), học theo ô "Tìm đặt phòng, khách, hoặc đi tới…" của ASTA:
 * - chưa gõ: Gần đây + thao tác hay dùng; gõ 1 ký tự: lọc màn hình và nhắc gõ thêm; từ 2 ký tự: tìm đặt phòng và khách
 * - đặt phòng hiện trạng thái, ngày ở, số phòng, cơ sở, kèm nút Mở / Folio / Nhận phòng / Trả phòng ngay trên dòng
 * - xem toàn chuỗi thì tìm ở mọi cơ sở được giao; tab lọc Tất cả / Đặt phòng / Khách / Màn hình
 * Gõ không dấu vẫn tìm được ("dat phong" ra "Đặt phòng").
 */
export function CommandPalette({ me, propertyId, searchIn }: { me: Access; propertyId: string | null; searchIn: ShellProperty[] }) {
  const router = useRouter();
  const can = useCan();
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [recent, setRecent] = useState<Cmd[]>([]);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [outId, setOutId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scopeKey = searchIn.map((p) => p.id).join(',');
  const bdOf = useMemo(() => new Map(searchIn.map((p) => [p.id, p.businessDate.slice(0, 10)])), [searchIn]);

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
    if (open) setRecent(readRecent());
    else {
      setQ('');
      setHits([]);
      setSearched('');
      setScope('all');
    }
  }, [open]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits([]);
      setLoading(false);
      setSearched('');
      return;
    }
    setLoading(true);
    let live = true;
    const t = window.setTimeout(
      () =>
        searchAction(term, scopeKey ? scopeKey.split(',') : [])
          .then((h) => live && setHits(h), () => live && setHits([]))
          .finally(() => {
            if (!live) return;
            setLoading(false);
            setSearched(term);
          }),
      200,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, scopeKey]);

  const base = useMemo<Cmd[]>(() => {
    const seen = new Set<string>();
    const nav: Cmd[] = [];
    for (const m of visibleModules(me))
      for (const i of m.items) {
        if (seen.has(i.href)) continue;
        seen.add(i.href);
        nav.push({ id: `nav:${i.href}`, kind: 'nav', group: 'Màn hình', label: i.label, hint: m.label, href: i.href });
      }
    const create = QUICK_CREATE.filter((i) => canSee(me, i)).map((i) => ({ id: `new:${i.href}`, kind: 'create' as const, group: 'Tạo mới', label: i.label, href: i.href }));
    return [{ id: 'nav:/', kind: 'nav' as const, group: 'Màn hình', label: 'Tổng quan', href: '/' }, ...nav, ...create];
  }, [me]);

  const term = q.trim();
  const all = useMemo<Cmd[]>(() => {
    if (!term) {
      // Chưa gõ: Gần đây, tạo nhanh, vài màn hình hay dùng của vai trò
      const create = base.filter((c) => c.kind === 'create');
      const top = base.filter((c) => c.kind === 'nav').slice(1, 6).map((c) => ({ ...c, group: 'Đi tới' }));
      return [...recent.map((c) => ({ ...c, kind: 'recent' as const, group: 'Gần đây' })), ...create, ...top];
    }
    const f = fold(term);
    const local = base.filter((c) => fold(`${c.label} ${c.hint ?? ''}`).includes(f));
    const remote = hits.map((h) => ({ id: `${h.kind}:${h.id}`, kind: h.kind, group: h.kind === 'reservation' ? 'Đặt phòng' : 'Khách hàng', label: h.title, hint: h.subtitle, href: h.href, hit: h }));
    return [...remote, ...local];
  }, [term, base, hits, recent]);
  const counts = useMemo(() => ({ all: all.length, reservation: all.filter((c) => c.kind === 'reservation').length, guest: all.filter((c) => c.kind === 'guest').length, nav: all.filter((c) => c.kind === 'nav' || c.kind === 'create').length }), [all]);
  const cmds = useMemo(() => (scope === 'all' ? all : all.filter((c) => (scope === 'nav' ? c.kind === 'nav' || c.kind === 'create' : c.kind === scope))).slice(0, 40), [all, scope]);
  useEffect(() => setSel(0), [q, hits, scope]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const go = (c?: Cmd, href?: string) => {
    if (!c) return;
    pushRecent(c);
    setOpen(false);
    router.push(href ?? c.href);
  };
  const moreHref = (() => {
    const pid = propertyId ?? searchIn[0]?.id;
    return term.length >= 2 && pid ? `/reservations?${new URLSearchParams({ property: pid, view: 'all', q: term })}` : null;
  })();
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
    } else if (e.key === 'Tab' && !e.shiftKey && term) {
      // Tab đổi phạm vi tìm (Tất cả → Đặt phòng → Khách → Màn hình)
      e.preventDefault();
      setScope((s) => SCOPES[(SCOPES.findIndex((x) => x.key === s) + 1) % SCOPES.length].key);
    }
  };

  // Đóng bảng tìm trước rồi mới hỏi lại, để hộp xác nhận không bị bảng tìm che
  const quickCheckIn = async (c: Cmd) => {
    const h = c.hit!;
    pushRecent(c);
    setOpen(false);
    if (!(await ask({ action: 'fo.checkin', subject: `${h.code} · ${h.guest}${h.rooms?.length ? ` · phòng ${h.rooms.join(', ')}` : ''}` }))) return;
    setBusy(true);
    const r = await checkIn(h.id).finally(() => setBusy(false));
    if (!r?.error) router.push(h.href);
  };
  // Mở hộp "Thu tiền và trả phòng" dùng chung, dù folio còn nợ hay đã về 0: thấy số nợ, thu và trả ngay tại đây
  const quickCheckOut = (c: Cmd) => {
    pushRecent(c);
    setOpen(false);
    setOutId(c.hit!.id);
  };

  const actionBtn = 'inline-flex h-11 items-center rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted disabled:opacity-50';
  const short = term.length === 1;
  let last = '';
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(btn, 'w-11 justify-center px-0 lg:w-72 lg:justify-start lg:border lg:border-border lg:bg-secondary lg:px-3 lg:text-muted-foreground')} aria-label="Tìm đặt phòng, khách hoặc đi tới màn hình (Ctrl K)">
        <Search className="size-[18px] shrink-0 lg:size-4" />
        <span className="hidden flex-1 truncate whitespace-nowrap text-left lg:inline">Tìm đặt phòng, khách, đi tới…</span>
        <kbd className="hidden rounded border border-border bg-card px-1.5 font-sans text-2xs lg:inline">Ctrl K</kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
          className="inset-0 top-0 flex h-dvh max-h-none flex-col gap-0 rounded-none p-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] sm:bottom-auto sm:right-auto sm:left-1/2 sm:top-[12%] sm:h-auto sm:max-h-[80dvh] sm:max-w-2xl sm:translate-y-0 sm:rounded-xl sm:pb-0 sm:pt-0 sm:data-[state=open]:slide-in-from-top-3 sm:data-[state=closed]:slide-out-to-top-2"
        >
          <DialogTitle className="sr-only">Tìm kiếm và lệnh nhanh</DialogTitle>
          <div className="flex items-center gap-2 border-b pl-4 pr-14 sm:pr-12">
            {loading ? <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden /> : <Search className="size-4 shrink-0 text-muted-foreground" />}
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKey}
              placeholder="Mã đặt phòng, mã OTA, tên khách, số phòng hoặc tên màn hình"
              className="h-14 flex-1 bg-transparent text-base outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 placeholder:text-muted-foreground sm:h-12 sm:text-sm"
              aria-label="Tìm kiếm"
              role="combobox"
              aria-expanded
              aria-controls="lc-cmd-list"
              aria-activedescendant={cmds[sel] ? `lc-cmd-${sel}` : undefined}
              enterKeyHint="search"
              autoComplete="off"
            />
          </div>
          {term && (
            <div role="tablist" aria-label="Phạm vi tìm" className="flex gap-1 overflow-x-auto border-b px-3 py-2 [scrollbar-width:none]">
              {SCOPES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="tab"
                  aria-selected={scope === s.key}
                  onClick={() => {
                    setScope(s.key);
                    inputRef.current?.focus();
                  }}
                  className={cn('inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm', scope === s.key ? 'border-foreground font-medium' : 'text-muted-foreground hover:bg-muted')}
                >
                  {s.label}
                  <span className="tabular-nums opacity-70">{counts[s.key]}</span>
                </button>
              ))}
            </div>
          )}
          <div ref={listRef} id="lc-cmd-list" role="listbox" aria-busy={loading} className="min-h-0 flex-1 overflow-y-auto p-2 sm:max-h-[min(60dvh,30rem)] sm:flex-none">
            {short && <p className="px-3 py-2 text-xs text-muted-foreground">Gõ thêm ít nhất 1 ký tự để tìm đặt phòng và khách.</p>}
            {loading && hits.length === 0 && (scope === 'all' || scope === 'reservation' || scope === 'guest') && (
              <div aria-label="Đang tìm" className="space-y-1 px-1 py-1">
                <p className="px-2 pb-1 text-xs text-muted-foreground">Đang tìm đặt phòng và khách…</p>
                {[0, 1, 2].map((k) => (
                  <div key={k} className="flex items-center gap-3 rounded-md px-2 py-2">
                    <span className="size-8 shrink-0 animate-pulse rounded-md bg-muted" />
                    <span className="flex-1 space-y-1.5">
                      <span className="block h-3 w-2/5 animate-pulse rounded bg-muted" />
                      <span className="block h-2.5 w-3/5 animate-pulse rounded bg-muted" />
                    </span>
                  </div>
                ))}
              </div>
            )}
            {!loading && cmds.length === 0 && (
              <div className="px-3 py-8 text-center text-sm">
                {term.length >= 2 && searched === term ? (
                  <>
                    <p className="font-medium">Không có kết quả cho “{term}”</p>
                    <p className="mt-1 text-muted-foreground">Thử mã đặt phòng, mã OTA, số phòng hoặc một phần tên khách.</p>
                  </>
                ) : !term ? (
                  <p className="text-muted-foreground">Gõ mã đặt phòng, tên khách, số phòng hoặc tên màn hình.</p>
                ) : null}
              </div>
            )}
            {cmds.map((c, i) => {
              const head = c.group !== last ? c.group : null;
              last = c.group;
              const Icon = KIND_ICON[c.hit ? c.hit.kind : c.kind];
              const h = c.hit;
              const isRes = h?.kind === 'reservation';
              const pid = h?.propertyId;
              const bd = pid ? bdOf.get(pid) : undefined;
              const canIn = isRes && h.status === 'CONFIRMED' && !!bd && !!h.checkIn && h.checkIn <= bd && can('FO.CHECKIN', pid);
              const canOut = isRes && h.status === 'CHECKED_IN' && can('FO.CHECKOUT', pid);
              return (
                <div key={c.id}>
                  {head && <div className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground first:pt-1">{head}</div>}
                  <div
                    id={`lc-cmd-${i}`}
                    data-idx={i}
                    role="option"
                    aria-selected={i === sel}
                    onMouseMove={() => setSel(i)}
                    className={cn('group flex min-h-14 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm', i === sel && 'bg-accent text-accent-foreground')}
                  >
                    <button type="button" tabIndex={-1} onClick={() => go(c)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                      <span className={cn('grid size-8 shrink-0 place-items-center rounded-md', isRes ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')} aria-hidden>
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        {isRes ? (
                          <>
                            <span className="flex min-w-0 items-center gap-2">
                              {pid && <span className={cn('shrink-0 text-xs font-semibold', propertyStyle(pid).text)}>[{PROPERTY_SEARCH_TAG[pid] ?? propertyStyle(pid).short}]</span>}
                              <span className="truncate font-medium"><Mark text={h.guest ?? ''} q={term} /></span>
                              {h.status && <StatusBadge status={h.status} className="shrink-0" />}
                            </span>
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                              <span className="font-medium text-foreground/80"><Mark text={h.code ?? ''} q={term} /></span>
                              <span className="tabular-nums">{dmShort(h.checkIn)} → {dmShort(h.checkOut)}</span>
                              {h.rooms && h.rooms.length > 0 && <span>Phòng <Mark text={h.rooms.join(', ')} q={term} /></span>}
                              {h.balance && Number(h.balance) !== 0 && <span className="tabular-nums">Số dư {Number(h.balance).toLocaleString('vi-VN')}</span>}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="truncate"><Mark text={c.label} q={term} /></span>
                              {h?.vip && <span className="shrink-0 rounded-full bg-brand-gold/25 px-1.5 text-2xs font-semibold">VIP {h.vip}</span>}
                            </span>
                            {c.hint && <span className="block truncate text-xs text-muted-foreground">{c.hint}</span>}
                          </>
                        )}
                      </span>
                    </button>
                    {isRes ? (
                      <span className="flex shrink-0 items-center gap-1">
                        {canIn && <button type="button" disabled={busy} onClick={() => quickCheckIn(c)} className={cn(actionBtn, 'border-primary/40 text-primary')}>Nhận phòng</button>}
                        {canOut && <button type="button" disabled={busy} onClick={() => quickCheckOut(c)} className={cn(actionBtn, 'border-primary/40 text-primary')}>Trả phòng</button>}
                        <button type="button" onClick={() => go(c, `${c.href}#folio`)} className={cn(actionBtn, 'hidden sm:inline-flex')}>Folio</button>
                        <button type="button" onClick={() => go(c)} className={cn(actionBtn, 'hidden sm:inline-flex')}>Mở</button>
                      </span>
                    ) : (
                      i === sel && <CornerDownLeft className="hidden size-3.5 shrink-0 text-muted-foreground sm:block" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-4 whitespace-nowrap border-t px-4 py-2 text-xs text-muted-foreground">
            <span className="hidden sm:inline">↑ ↓ chọn</span>
            <span className="hidden sm:inline">Enter mở</span>
            {term && <span className="hidden sm:inline">Tab đổi phạm vi</span>}
            <span className="hidden sm:inline">Esc đóng</span>
            {!propertyId && searchIn.length > 1 && <span>Đang tìm ở {searchIn.length} cơ sở</span>}
            {moreHref && (
              <Link href={moreHref} onClick={() => setOpen(false)} className="ml-auto inline-flex h-9 min-w-0 items-center font-medium text-primary underline-offset-2 hover:underline sm:h-auto">
                <span className="truncate">Xem tất cả đặt phòng khớp “{term}”</span>
              </Link>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <CheckOutDialog id={outId} onClose={() => setOutId(null)} />
    </>
  );
}
