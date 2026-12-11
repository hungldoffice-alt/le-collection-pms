import { hasOutlets, hasRooms } from '@lc/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import type { Me, Property, Workspace } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { canSee, NAV_MODULES, WORKSPACES } from '@/lib/modules';
import { cn } from '@/lib/utils';

/**
 * Trang chủ phân hệ (workspace kiểu Opera Cloud): số liệu hôm nay ở trên, việc cần làm ở giữa, lối tắt ở dưới.
 * Mỗi việc bấm vào là tới đúng màn hình xử lý của cơ sở đang chọn.
 */
export default async function WorkspacePage({ params, searchParams }: { params: { module: string }; searchParams: { property?: string } }) {
  const ws = WORKSPACES.find((w) => w.slug === params.module);
  if (!ws) notFound();
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const chain = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => (ws.spa ? true : ['fo', 'cashier', 'hk', 'sm'].includes(ws.slug) ? hasRooms(p.kind) : hasOutlets(p.kind)) && (chain || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Tài khoản chưa được gán cơ sở nào" description="Nhờ quản trị gán chức danh tại một cơ sở." />;
  const data = await api<Workspace>(`/properties/${pid}/workspace/${ws.slug}`).catch((e) => {
    if (e instanceof ApiError && (e.status === 403 || e.status === 400)) return null;
    throw e;
  });
  const mod = NAV_MODULES.find((m) => m.key === ws.nav);
  const shortcuts = (mod?.items ?? []).filter((i) => !i.href.startsWith('/ws/') && canSee(me, i));
  const value = (s: Workspace['stats'][number]) => (s.kind === 'money' ? <Money value={s.value} /> : s.kind === 'percent' ? `${s.value}%` : s.value);

  return (
    <div className="space-y-5">
      <PageHeader title={ws.title} description={data ? `Ngày kinh doanh ${data.businessDate.split('-').reverse().join('/')}. ${ws.description}` : ws.description} />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/ws/${ws.slug}?property=${id}`} />}

      {!data ? (
        <EmptyState title="Tài khoản không dùng phân hệ này tại cơ sở đã chọn" description="Chọn cơ sở khác hoặc nhờ quản trị gán thêm chức danh." />
      ) : (
        <>
          <div className={cn('grid grid-cols-2 gap-3', data.stats.length >= 4 ? 'md:grid-cols-4' : 'md:grid-cols-3')}>
            {data.stats.map((s) => (
              <Stat key={s.key} label={s.label} value={value(s)} sub={s.sub} />
            ))}
          </div>

          <section className="space-y-2" aria-labelledby="ws-tasks">
            <h2 id="ws-tasks" className="text-sm font-semibold text-muted-foreground">Việc cần làm</h2>
            {data.tasks.length === 0 ? (
              <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">Không có việc nào đang chờ. Mọi thứ đã xử lý xong.</p>
            ) : (
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {data.tasks.map((t) => (
                  <li key={t.key}>
                    <Link href={t.href} className="flex min-h-12 items-center gap-3 px-4 py-2.5 hover:bg-muted/60">
                      <span className={cn('size-2 shrink-0 rounded-full', t.tone === 'warn' ? 'bg-gold' : 'bg-primary')} aria-hidden />
                      <span className="flex-1 text-sm">{t.title}</span>
                      <span className={cn('rounded-full px-2.5 text-sm font-semibold tabular-nums', t.tone === 'warn' ? 'bg-gold/15 text-gold' : 'bg-muted')}>{t.count}</span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {shortcuts.length > 0 && (
        <section className="space-y-2" aria-labelledby="ws-links">
          <h2 id="ws-links" className="text-sm font-semibold text-muted-foreground">Màn hình trong phân hệ</h2>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {shortcuts.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link href={href.includes('?') ? href : `${href}?property=${pid}`} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card px-3 text-sm font-medium hover:border-primary">
                  <Icon className="size-5 shrink-0 text-primary" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
