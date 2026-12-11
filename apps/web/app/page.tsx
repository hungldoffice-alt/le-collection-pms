import { hasRooms, PROPERTY_KINDS, PROPERTY_STATUS } from '@lc/shared';
import Link from 'next/link';
import { BarChart3, BedDouble, CalendarRange, Flower2, Sparkles, UtensilsCrossed } from 'lucide-react';
import { OccupancyBars } from '@/components/pms/charts';
import { PageHeader, Stat } from '@/components/pms/layout';
import { propertyStyle } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { type Dashboard, type Me, type Property } from '@/lib/api';
import { redirect } from 'next/navigation';
import { homeFor, visibleModules } from '@/lib/modules';
import { dmy, vndShort } from '@/lib/format';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';

/** Trang chủ toàn chuỗi: mỗi cơ sở một thẻ mang màu nhận diện, lối tắt tới việc hay làm nhất. */
export default async function Home() {
  let props: Property[] = [];
  let err = '';
  const me = await api<Me>('/auth/me').catch(() => null);
  // Nhân viên tác nghiệp vào thẳng trang chủ phân hệ của mình; quản lý, quản trị ở lại trang tổng quan
  const home = homeFor(me);
  if (home) redirect(home);
  const chain = !!me?.roles.some((r) => r.propertyId === null);
  const mods = visibleModules(me);
  try {
    props = await api<Property[]>('/properties');
  } catch (e) {
    err = (e as Error).message;
  }
  // Số liệu 14 ngày của từng cơ sở lưu trú; vai trò không xem được doanh thu (buồng phòng) thì chỉ hiện lối tắt
  const dash = new Map<string, Dashboard>();
  await Promise.all(
    props.filter((p) => hasRooms(p.kind)).map((p) =>
      api<Dashboard>(`/properties/${p.id}/dashboard?days=14`).then((d) => dash.set(p.id, d), () => undefined),
    ),
  );
  const all = [...dash.values()];
  const total = all.reduce(
    (a, d) => ({ occ: a.occ + d.today.occupied, avail: a.avail + d.today.available, arr: a.arr + d.today.arrivals, dep: a.dep + d.today.departures, guests: a.guests + d.today.guests, rev14: a.rev14 + BigInt(d.period.revenue) }),
    { occ: 0, avail: 0, arr: 0, dep: 0, guests: 0, rev14: 0n },
  );
  return (
    <div className="space-y-5">
      <PageHeader title={chain ? 'Toàn chuỗi' : 'Tổng quan'} description={chain ? `${props.length} cơ sở trong chuỗi. Chọn một cơ sở để mở lịch phòng, buồng phòng, nhà hàng hoặc lịch spa.` : 'Các cơ sở bạn được phân công.'} />
      {err && <Alert variant="destructive" title="Không kết nối được máy chủ API">{err}</Alert>}
      {all.length > 0 && (
        <section aria-label="Toàn chuỗi tối nay" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={chain ? 'Công suất tối nay (toàn chuỗi)' : 'Công suất tối nay'} value={`${total.avail ? Math.round((total.occ / total.avail) * 100) : 0}%`} sub={`${total.occ}/${total.avail} phòng · ${total.guests} khách`} />
          <Stat label="Khách đến hôm nay" value={total.arr} />
          <Stat label="Khách đi hôm nay" value={total.dep} />
          <Stat label="Doanh thu phòng 14 ngày tới" value={vndShort(total.rev14)} sub="Đã đặt, giá gồm phí và VAT" />
        </section>
      )}
      <section aria-labelledby="modules" className="space-y-2">
        <h2 id="modules" className="text-sm font-semibold text-muted-foreground">Phân hệ</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
          {mods.map((m) => (
            <li key={m.key} className="rounded-xl border bg-card p-3">
              <Link href={m.items[0].href} className="flex items-center gap-2 font-medium hover:text-primary">
                <m.icon className="size-5 text-primary" />
                {m.label}
              </Link>
              <ul className="mt-2 space-y-0.5 text-sm">
                {m.items.slice(0, 5).map((i) => (
                  <li key={i.href}><Link href={i.href} className="block rounded px-1 py-1 text-muted-foreground hover:bg-muted hover:text-foreground">{i.label}</Link></li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {props.map((p) => {
          const s = propertyStyle(p.id);
          const spa = p.kind === 'SPA';
          const fnbOnly = p.kind === 'RESTAURANT';
          const links = spa
            ? [{ href: `/spa?property=${p.id}`, label: 'Lịch spa', icon: Flower2 }]
            : fnbOnly
            ? [{ href: `/fnb?property=${p.id}`, label: 'Sơ đồ bàn', icon: UtensilsCrossed }]
            : [
                { href: `/tape-chart?property=${p.id}`, label: 'Lịch phòng', icon: CalendarRange },
                { href: `/dashboard?property=${p.id}`, label: 'Báo cáo', icon: BarChart3 },
                { href: `/hk?property=${p.id}`, label: 'Buồng phòng', icon: BedDouble },
              ];
          const d = dash.get(p.id);
          return (
            <li key={p.id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
              <div className={cn('h-1.5', s.dot)} aria-hidden />
              <div className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className={cn('text-xs font-medium', s.text)}>{spa ? 'Spa & Wellness' : fnbOnly ? 'Nhà hàng' : PROPERTY_KINDS[p.kind as keyof typeof PROPERTY_KINDS] ?? 'Lưu trú'}{p.status && p.status !== 'ACTIVE' && ` · ${PROPERTY_STATUS[p.status]}`}</div>
                  <div className="mt-0.5 font-display text-lg font-semibold leading-snug">{p.name}</div>
                  <div className="mt-1 text-sm text-muted-foreground">Ngày kinh doanh {dmy(p.businessDate)}</div>
                  {d && (
                    <div className="mt-2 text-sm">
                      <span className="text-2xl font-semibold tabular-nums">{Math.round(d.today.occupancy)}%</span>{' '}
                      <span className="text-muted-foreground">tối nay · {d.today.occupied}/{d.today.available} phòng</span>
                      <div className="text-xs text-muted-foreground">Đến {d.today.arrivals} · Đi {d.today.departures} · 14 ngày tới {d.period.occupancy}%</div>
                    </div>
                  )}
                </div>
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-full', s.soft, s.text)}>
                  {spa ? <Sparkles className="size-5" /> : fnbOnly ? <UtensilsCrossed className="size-5" /> : <BedDouble className="size-5" />}
                </span>
              </div>
              {d && (
                <Link href={`/dashboard?property=${p.id}`} className="block px-4 pb-3" aria-label={`Báo cáo ${p.name}`}>
                  <OccupancyBars bare height={48} fill={s.dot} today={d.businessDate} data={d.forecast.map((f) => ({ date: f.date, value: f.occupancy, label: `${f.occupancy}% · ${f.occupied}/${f.available} phòng` }))} />
                </Link>
              )}
              <div className="grid grid-flow-col border-t">
                {links.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className="flex h-12 items-center justify-center gap-2 border-l text-sm font-medium first:border-l-0 hover:bg-muted">
                    <Icon className="size-4 text-muted-foreground" />
                    {label}
                  </Link>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
