import Link from 'next/link';
import { cookies, headers } from 'next/headers';
import { hasOutlets, hasRooms } from '@lc/shared';
import { ChevronRight, Plus, UsersRound } from 'lucide-react';
import { EmptyState, Money } from '@/components/pms/layout';
import type { InboxItem, Me, Property, Workspace } from '@/lib/api';
import { allowedModules, QUICK_CREATE, canSee, visibleModules, WORKSPACE_CORE, type NavItem, type NavModule } from '@/lib/modules';
import { PROPERTY_COOKIE } from '@/lib/property-pages';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';

/** Phân hệ -> trang chủ phân hệ có số liệu hôm nay (GET properties/:id/workspace/:slug) */
const WS_OF: Record<string, string> = { FO: 'fo', HK: 'hk', SM: 'sm', POS: 'pos', BO: 'bo', HR: 'hr' };
/** Số ô lớn mỗi phân hệ; màn hình còn lại gom vào "Thêm màn hình" */
const BIG = 8;

/** Màu ô theo phân hệ (token thiết kế): lưu trú teal, buồng phòng cát, nhà hàng cam đất, spa ô liu */
function tone(mod: string, href: string) {
  if (href.startsWith('/spa')) return { icon: 'bg-module-spa-soft text-module-spa', head: 'text-module-spa', ring: 'hover:border-module-spa' };
  if (mod === 'POS') return { icon: 'bg-module-fnb-soft text-module-fnb', head: 'text-module-fnb', ring: 'hover:border-module-fnb' };
  if (mod === 'HK') return { icon: 'bg-module-hk-soft text-gold-deep', head: 'text-gold-deep', ring: 'hover:border-gold' };
  return { icon: 'bg-module-hotel-soft text-primary', head: 'text-primary', ring: 'hover:border-primary' };
}

const hello = () => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
  return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
};

/**
 * Màn hình chính của nhân viên (không phải quản trị, quản lý): không thanh menu, mọi việc mở từ ô lớn theo phân hệ và quyền.
 * Trên cùng là việc cần làm và số liệu hôm nay của bộ phận mình tại cơ sở đang chọn. Quyền không đổi: ô chỉ hiện màn hình
 * tài khoản mở được (canSee), máy chủ API vẫn kiểm từng thao tác.
 */
export async function StaffHome({ me }: { me: Me }) {
  const props = await api<Property[]>('/properties').catch(() => [] as Property[]);
  const chain = me.roles.some((r) => r.propertyId === null);
  const mine = chain ? props : props.filter((p) => me.roles.some((r) => r.propertyId === p.id));
  const wanted = (await headers()).get('x-lc-property') ?? (await cookies()).get(PROPERTY_COOKIE)?.value ?? '';
  const current = mine.find((p) => p.id === wanted) ?? mine[0] ?? null;
  const access = { roles: me.roles, perms: me.perms, pid: current?.id ?? null, sites: mine.map((p) => ({ id: p.id, kind: p.kind })) };
  const mods = visibleModules(access);
  const allowed = allowedModules(access);
  // Phân hệ của bộ phận mình thành nhóm riêng; mục dùng chung nằm ở phân hệ khác (yêu cầu khách, sổ giao ca, an toàn lao động, Của tôi) gom vào "Việc chung"
  const own = mods.filter((m) => !allowed || allowed.has(m.key));
  const sharedItems = mods.filter((m) => allowed && !allowed.has(m.key)).flatMap((m) => m.items);
  const seen = new Set(own.flatMap((m) => m.items.map((i) => i.href)));
  const common = sharedItems.filter((i) => !seen.has(i.href) && (seen.add(i.href), true));
  const create = QUICK_CREATE.filter((i) => canSee(access, i));

  // Số liệu hôm nay: trang chủ phân hệ của từng nhóm, tại cơ sở đang chọn (cơ sở không có phòng / điểm bán thì bỏ qua)
  const fits = (slug: string, p: Property | null) => !!p && (slug === 'pos' ? hasOutlets(p.kind) || p.kind === 'SPA' : ['fo', 'hk', 'sm'].includes(slug) ? hasRooms(p.kind) : true);
  const data = new Map<string, Workspace>();
  await Promise.all(
    own.map((m) => WS_OF[m.key]).filter((s): s is string => !!s && fits(s, current)).map((slug) =>
      api<Workspace>(`/properties/${current!.id}/workspace/${slug}`).then((d) => data.set(slug, d), () => undefined),
    ),
  );
  const tasks = [...data.values()].flatMap((d) => d.tasks).filter((t, i, a) => a.findIndex((x) => x.key === t.key) === i);
  tasks.sort((a, b) => Number(b.category === 'URGENT') - Number(a.category === 'URGENT') || b.count - a.count);
  const businessDate = [...data.values()][0]?.businessDate ?? current?.businessDate;
  const withProp = (href: string) => (current && !href.includes('?') ? `${href}?property=${current.id}` : href);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{hello()},</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{me.fullName || me.username}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {current ? current.name : 'Chưa được gán cơ sở'}
            {businessDate ? ` · Ngày kinh doanh ${businessDate.split('-').reverse().join('/')}` : ''}
          </p>
        </div>
        {create.length > 0 && (
          <div className="-mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:flex-wrap sm:px-0">
            {create.slice(0, 3).map((c) => (
              <Link key={c.href} href={c.href} className="inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border bg-card px-4 text-sm font-medium hover:border-primary">
                <Plus className="size-4 text-primary" />
                {c.label}
              </Link>
            ))}
          </div>
        )}
      </header>

      {mods.length === 0 && <EmptyState title="Tài khoản chưa được phân quyền màn hình nào" description="Nhờ quản trị gán chức danh tại cơ sở anh/chị làm việc." />}

      {tasks.length > 0 && (
        <section aria-labelledby="staff-tasks" className="space-y-2">
          <h2 id="staff-tasks" className="text-sm font-semibold text-muted-foreground">Việc cần làm hôm nay</h2>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {tasks.slice(0, 6).map((t) => (
              <li key={t.key}>
                <Link href={t.href} className={cn('flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 py-2.5 hover:border-primary', t.category === 'URGENT' && 'border-destructive/40 bg-destructive/5')}>
                  <span className={cn('flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-sm font-semibold tabular-nums', t.category === 'URGENT' ? 'bg-destructive text-destructive-foreground' : t.tone === 'warn' ? 'bg-gold-soft text-gold-deep' : 'bg-module-hotel-soft text-primary')}>{t.count}</span>
                  <span className="flex-1 text-sm font-medium">{t.title}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {own.map((m) => (
        <ModuleSection key={m.key} mod={m} stats={WS_OF[m.key] ? data.get(WS_OF[m.key])?.stats : undefined} withProp={withProp} />
      ))}

      {common.length > 0 && (
        <section aria-labelledby="staff-common" className="space-y-3">
          <h2 id="staff-common" className="flex items-center gap-2 text-base font-semibold">
            <UsersRound className="size-5 text-muted-foreground" />
            Việc chung
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{common.map((i) => <Tile key={i.href} item={i} mod="" href={withProp(i.href)} />)}</ul>
        </section>
      )}
    </div>
  );
}

function ModuleSection({ mod, stats, withProp }: { mod: NavModule; stats?: Workspace['stats']; withProp: (h: string) => string }) {
  const Icon = mod.icon;
  const t = tone(mod.key, '');
  const wsHome = mod.items.find((i) => i.href.startsWith('/ws/') && i.label === 'Trang chủ');
  // Ô: bỏ "Trang chủ" phân hệ (số liệu đã ở đây); lễ tân xếp 8 việc chính trước theo đúng thứ tự
  const items = mod.items.filter((i) => i !== wsHome);
  const core = WORKSPACE_CORE[WS_OF[mod.key] ?? ''];
  const ordered = core ? [...core.map((h) => items.find((i) => i.href === h)).filter((i): i is NavItem => !!i), ...items.filter((i) => !core.includes(i.href))] : items;
  const big = ordered.slice(0, BIG);
  const more = ordered.slice(BIG);
  const value = (s: Workspace['stats'][number]) => (s.kind === 'money' ? <Money value={s.value} /> : s.kind === 'percent' ? `${s.value}%` : s.value);
  return (
    <section aria-labelledby={`mod-${mod.key}`} className="lc-rise space-y-3 rounded-2xl border bg-card/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`mod-${mod.key}`} className="flex items-center gap-2.5 text-lg font-semibold">
          <span className={cn('flex size-9 items-center justify-center rounded-xl', t.icon)}><Icon className="size-5" /></span>
          {mod.label}
        </h2>
        {wsHome && (
          <Link href={withProp(wsHome.href)} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline">
            Xem chi tiết hôm nay <ChevronRight className="size-4" />
          </Link>
        )}
      </div>
      {stats && stats.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stats.slice(0, 4).map((s) => (
            <div key={s.key} className="rounded-xl bg-background px-3 py-2.5">
              <dt className="truncate text-xs text-muted-foreground">{s.label}</dt>
              <dd className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight">{value(s)}</dd>
            </div>
          ))}
        </dl>
      )}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{big.map((i) => <Tile key={i.href} item={i} mod={mod.key} href={withProp(i.href)} />)}</ul>
      {more.length > 0 && (
        <details className="group">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" />
            Thêm {more.length} màn hình
          </summary>
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {more.map((i) => (
              <li key={i.href}>
                <Link href={withProp(i.href)} className="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm hover:bg-muted">
                  <i.icon className={cn('size-4 shrink-0', tone(mod.key, i.href).head)} />
                  {i.label}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Tile({ item, mod, href }: { item: NavItem; mod: string; href: string }) {
  const t = tone(mod, item.href);
  return (
    <li className="lc-rise">
      <Link href={href} className={cn('lc-lift flex h-full min-h-[6.25rem] flex-col justify-between gap-2.5 rounded-2xl border bg-card p-3.5 shadow-sm sm:min-h-[7rem] sm:p-4', t.ring)}>
        <span className={cn('flex size-10 items-center justify-center rounded-xl sm:size-11', t.icon)}><item.icon className="size-[22px] sm:size-6" /></span>
        <span className="text-sm font-semibold leading-snug">{item.label}</span>
      </Link>
    </li>
  );
}
