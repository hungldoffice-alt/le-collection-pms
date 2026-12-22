import { hasRooms, nightAuditLagDays, PROPERTY_KINDS, PROPERTY_STATUS } from '@lc/shared';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { BarChart3, BedDouble, CalendarRange, Flower2, Sparkles, UserRound, UtensilsCrossed } from 'lucide-react';
import { OccupancyBars } from '@/components/pms/charts';
import { PageHeader, Stat } from '@/components/pms/layout';
import { propertyStyle } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { type Dashboard, type InboxItem, type Me, type Property } from '@/lib/api';
import { redirect, unstable_rethrow } from 'next/navigation';
import { canSee, homeFor, isStaffView, NAV_MODULES, visibleModules } from '@/lib/modules';
import { StaffHome } from './staff-home';
import { PROPERTY_COOKIE } from '@/lib/property-pages';
import { dmy, vndShort } from '@/lib/format';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { CountUp } from '@/components/pms/motion';

/** Spa hôm nay (GET properties/:id/spa/today) */
interface SpaToday { appointments: number; inProgress: number; rooms: number; utilizationPct: number; therapistsOnDuty: number; therapists: number }

/** Trang chủ toàn chuỗi: mỗi cơ sở một thẻ mang màu nhận diện, lối tắt tới việc hay làm nhất. */
export default async function Home() {
  let props: Property[] = [];
  let err = '';
  const me = await api<Me>('/auth/me').catch(() => null);
  // Nhân viên tác nghiệp: màn hình chính dạng ô lớn theo phân hệ và quyền (không thanh menu); quản lý, quản trị ở lại trang tổng quan
  if (me && isStaffView(me)) return <StaffHome me={me} />;
  const home = homeFor(me);
  if (home) redirect(home);
  const chain = !!me?.roles.some((r) => r.propertyId === null);
  const mods = visibleModules(me);
  try {
    props = await api<Property[]>('/properties');
  } catch (e) {
    // Chuyển trang (hết phiên → đăng nhập, chưa bật 2 lớp → bật 2 lớp) không phải lỗi kết nối: để Next chuyển tiếp
    unstable_rethrow(e);
    err = (e as Error).message;
  }
  // Số liệu 14 ngày của từng cơ sở lưu trú; vai trò không xem được doanh thu (buồng phòng) thì chỉ hiện lối tắt
  const dash = new Map<string, Dashboard>();
  await Promise.all(
    props.filter((p) => hasRooms(p.kind)).map((p) =>
      api<Dashboard>(`/properties/${p.id}/dashboard?days=14`).then((d) => dash.set(p.id, d), () => undefined),
    ),
  );
  // Rà giao diện 13/12: spa hôm nay và việc khẩn của từng cơ sở cho dải số liệu toàn chuỗi
  const spaToday = new Map<string, SpaToday>();
  const inbox = new Map<string, InboxItem[]>();
  await Promise.all([
    ...props.filter((p) => p.kind === 'SPA').map((p) => api<SpaToday>(`/properties/${p.id}/spa/today`).then((d) => spaToday.set(p.id, d), () => undefined)),
    ...props.map((p) => api<{ items: InboxItem[] }>(`/properties/${p.id}/inbox`).then((r) => inbox.set(p.id, r.items), () => undefined)),
  ]);
  const spaAll = [...spaToday.values()].reduce((a, x) => ({ appts: a.appts + x.appointments, live: a.live + x.inProgress }), { appts: 0, live: 0 });
  // Mục cấp chuỗi (sự cố kết nối) trả về ở mọi cơ sở: chỉ đếm một lần
  let chainCounted = false;
  const alerts = [...inbox.values()].flat().reduce(
    (a, i) => {
      if (i.key === 'integration') {
        if (chainCounted) return a;
        chainCounted = true;
      }
      const cat = i.category ?? (i.tone === 'warn' ? 'URGENT' : 'OPS');
      return cat === 'URGENT' ? { ...a, urgent: a.urgent + i.count } : cat === 'SYSTEM' ? { ...a, system: a.system + i.count } : { ...a, ops: a.ops + i.count };
    },
    { urgent: 0, ops: 0, system: 0 },
  );
  const urgentOf = (pid: string) => (inbox.get(pid) ?? []).filter((i) => (i.category ?? (i.tone === 'warn' ? 'URGENT' : 'OPS')) === 'URGENT' && i.key !== 'integration').reduce((a, i) => a + i.count, 0);
  const selected = (await cookies()).get(PROPERTY_COOKIE)?.value ?? '';
  const naItem = NAV_MODULES.flatMap((m) => m.items).find((i) => i.href === '/night-audit');
  const now = new Date();
  const all = [...dash.values()];
  const total = all.reduce(
    (a, d) => ({ occ: a.occ + d.today.occupied, avail: a.avail + d.today.available, arr: a.arr + d.today.arrivals, dep: a.dep + d.today.departures, guests: a.guests + d.today.guests, rev14: a.rev14 + BigInt(d.period.revenue) }),
    { occ: 0, avail: 0, arr: 0, dep: 0, guests: 0, rev14: 0n },
  );
  return (
    <div className="space-y-5">
      <PageHeader title={chain ? 'Toàn chuỗi' : 'Tổng quan'} description={chain ? `${props.length} cơ sở trong chuỗi. Chọn một cơ sở để mở lịch phòng, buồng phòng, nhà hàng hoặc lịch spa.` : 'Các cơ sở bạn được phân công.'} />
      {err && <Alert variant="destructive" title="Không kết nối được máy chủ API">{err}</Alert>}
      {(all.length > 0 || spaToday.size > 0 || inbox.size > 0) && (
        <section aria-label="Toàn chuỗi hôm nay" className="grid grid-cols-2 gap-3 pt-1 lg:grid-cols-4">
          <Stat label={chain ? 'Công suất tối nay (toàn chuỗi)' : 'Công suất tối nay'} className="lc-rise lc-lift" value={<><CountUp value={total.avail ? Math.round((total.occ / total.avail) * 100) : 0} />%</>} sub={`${total.occ}/${total.avail} phòng, ${total.guests} khách. Doanh thu phòng 14 ngày tới ${vndShort(total.rev14)}`} />
          <Stat className="lc-rise lc-lift [--i:1]" label="Khách đến, khách đi hôm nay" value={`${total.arr} đến, ${total.dep} đi`} sub="Các cơ sở lưu trú" />
          <Stat className="lc-rise lc-lift [--i:2]" label="Lịch spa hôm nay" value={<CountUp value={spaAll.appts} />} sub={spaToday.size ? `${spaAll.live} khách đang làm dịch vụ` : 'Không có cơ sở spa được giao'} />
          <Stat
            className="lc-rise lc-lift [--i:3]"
            label="Cảnh báo chưa xử lý"
            value={<span className={cn(alerts.urgent > 0 && 'text-destructive')}><CountUp value={alerts.urgent} /></span>}
            sub={`Khẩn cấp. Thêm ${alerts.ops} việc vận hành, ${alerts.system} việc hệ thống ở chuông thông báo`}
          />
        </section>
      )}
      <section aria-labelledby="modules" className="space-y-2">
        <h2 id="modules" className="text-sm font-semibold text-muted-foreground">Phân hệ</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {mods.map((m, i) => (
            <li key={m.key} style={{ '--i': i } as React.CSSProperties} className="lc-rise lc-lift group rounded-xl border bg-card p-3">
              <Link href={m.items[0].href} className="flex items-center gap-2 font-medium hover:text-primary">
                <span className="grid size-8 place-items-center rounded-lg bg-accent text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground"><m.icon className="size-4" /></span>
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
        {props.map((p, idx) => {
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
          const sp = spaToday.get(p.id);
          if (sp) links.push({ href: `/reports?key=spa-commission&propertyId=${p.id}`, label: 'Báo cáo', icon: BarChart3 }, { href: `/spa/therapists?property=${p.id}`, label: 'Kỹ thuật viên', icon: UserRound });
          // Trễ kiểm toán đêm: ngày kinh doanh còn ở sau hôm nay (giờ Việt Nam, cho tới 6 giờ sáng)
          const lag = hasRooms(p.kind) ? nightAuditLagDays(p.businessDate, now) : 0;
          const canNa = !!me && !!naItem && canSee(me, naItem, p.id);
          const urgent = urgentOf(p.id);
          const flat = !!d && d.forecast.length > 0 && d.forecast.every((f) => f.occupancy === 0);
          const on = p.id === selected;
          return (
            <li key={p.id} aria-current={on ? 'true' : undefined} style={{ '--i': idx } as React.CSSProperties} className={cn('lc-rise lc-lift overflow-hidden rounded-xl border bg-card shadow-sm', on && cn('ring-2 ring-offset-2 ring-offset-background', s.ring))}>
              <div className={cn('h-1.5', s.dot)} aria-hidden />
              <div className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <div className={cn('text-xs font-medium', s.text)}>{spa ? 'Spa & Wellness' : fnbOnly ? 'Nhà hàng' : PROPERTY_KINDS[p.kind as keyof typeof PROPERTY_KINDS] ?? 'Lưu trú'}{p.status && p.status !== 'ACTIVE' && ` · ${PROPERTY_STATUS[p.status]}`}</div>
                  <div className="mt-0.5 font-display text-lg font-semibold leading-snug">{p.name}</div>
                  <div className="mt-1 text-sm text-muted-foreground">Ngày kinh doanh {dmy(p.businessDate)}</div>
                  {(lag > 0 || urgent > 0 || on) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {on && <Badge variant="secondary">Đang chọn</Badge>}
                      {lag > 0 && <Badge variant="destructive">Trễ kiểm toán đêm {lag} ngày</Badge>}
                      {lag > 0 && canNa && <Link href={`/night-audit?property=${p.id}`} className="text-xs font-medium text-destructive underline underline-offset-2">Chạy kiểm toán đêm</Link>}
                      {urgent > 0 && <Badge variant="warning">{urgent} việc khẩn</Badge>}
                    </div>
                  )}
                  {d && (
                    <div className="mt-2 text-sm">
                      <span className="text-2xl font-semibold tabular-nums"><CountUp value={Math.round(d.today.occupancy)} />%</span>{' '}
                      <span className="text-muted-foreground">tối nay · {d.today.occupied}/{d.today.available} phòng</span>
                      <div className="text-xs text-muted-foreground">Đến {d.today.arrivals} · Đi {d.today.departures} · 14 ngày tới {d.period.occupancy}%</div>
                    </div>
                  )}
                  {sp && (
                    <div className="mt-2 text-sm">
                      <span className="text-2xl font-semibold tabular-nums"><CountUp value={sp.appointments} /></span> <span className="text-muted-foreground">lịch hẹn hôm nay, {sp.inProgress} đang làm</span>
                      <div className="text-xs text-muted-foreground">Phòng trị liệu dùng {sp.utilizationPct}% ({sp.rooms} phòng). Kỹ thuật viên trong ca {sp.therapistsOnDuty}/{sp.therapists}</div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={sp.utilizationPct} aria-label="Phòng trị liệu đã dùng">
                        <div className={cn('h-full rounded-full transition-[width] duration-1000', s.dot)} style={{ width: `${Math.min(100, sp.utilizationPct)}%` }} />
                      </div>
                    </div>
                  )}
                </div>
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-full', s.soft, s.text)}>
                  {spa ? <Sparkles className="size-5" /> : fnbOnly ? <UtensilsCrossed className="size-5" /> : <BedDouble className="size-5" />}
                </span>
              </div>
              {d && flat && (
                <Link href={`/dashboard?property=${p.id}`} className="block px-4 pb-3" aria-label={`Báo cáo ${p.name}`}>
                  <div className="flex h-12 items-end">
                    <div className="h-px w-full bg-border" aria-hidden />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">Chưa có dữ liệu 14 ngày tới</p>
                </Link>
              )}
              {d && !flat && (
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
