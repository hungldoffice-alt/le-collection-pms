import { DateInput } from '@/components/pms/date-input';
import { hasRooms, codeLabel } from '@lc/shared';
import Link from 'next/link';
import { Plus, Search } from 'lucide-react';
import type { CashierShift, MovementRow, Movements, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { ActionBar, EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { StatusBadge } from '@/components/pms/status';
import { LinkTabs } from '@/components/ui/link-tabs';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { ui } from '@/lib/ui';
import { dm, dmy, weekday } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MealBadge } from '../reservations/[id]/services-client';
import { RoomReadiness } from '@/components/pms/check-in';
import { RowActions } from './row-actions';
import { ShiftBar, type HandoverItem } from '../fnb/shift-client';

const TABS = [
  ['arrivals', 'Khách đến'],
  ['departures', 'Khách đi'],
  ['stayovers', 'Đang ở'],
] as const;
type Tab = (typeof TABS)[number][0];

/** Bàn lễ tân: khách đến, khách đi, khách đang ở của một ngày, thao tác nhận/trả phòng ngay trên dòng. */
export default async function FrontDesk(
  props: { searchParams: Promise<{ property?: string; tab?: string; date?: string }> }
) {
  const searchParams = await props.searchParams;
  const properties = (await api<Property[]>('/properties').catch(() => [] as Property[])).filter((p) => hasRooms(p.kind));
  const pid = properties.find((p) => p.id === searchParams.property)?.id ?? properties[0]?.id;
  if (!pid) return <EmptyState title="Chưa có cơ sở nào bạn được giao" description="Nhờ quản trị cấp quyền lễ tân cho cơ sở của bạn." />;
  const tab: Tab = TABS.some(([k]) => k === searchParams.tab) ? (searchParams.tab as Tab) : 'arrivals';
  const [m, shift, handover] = await Promise.all([
    api<Movements>(`/properties/${pid}/movements${searchParams.date ? `?date=${searchParams.date}` : ''}`).catch(() => null),
    api<CashierShift | null>(`/properties/${pid}/shifts/current`).catch(() => null),
    api<HandoverItem[]>(`/properties/${pid}/shift-log/pending-ack`).catch(() => [] as HandoverItem[]),
  ]);
  if (!m) return <Alert variant="destructive">Không tải được dữ liệu lễ tân. Kiểm tra máy chủ API rồi tải lại trang.</Alert>;
  const isToday = m.date === m.businessDate;
  const href = (o: { tab?: string; property?: string; date?: string | null }) => {
    const p = new URLSearchParams({ property: o.property ?? pid, tab: o.tab ?? tab });
    const d = o.date === undefined ? searchParams.date : o.date;
    if (d) p.set('date', d);
    return `/front-desk?${p}`;
  };
  const rows = m[tab];
  const s = m.summary;

  return (
    <div className="space-y-4 pb-24 sm:pb-0">
      <PageHeader
        title="Quầy lễ tân"
        meta={<>Ngày kinh doanh {dmy(m.businessDate)}{!isToday && <> · đang xem {weekday(m.date)} {dmy(m.date)}</>}</>}
        actions={
          <>
            <Link className={buttonVariants({ variant: 'outline' })} href={`/reservations?property=${pid}`}><Search className="size-4" />Tìm đặt phòng</Link>
            <Link className={buttonVariants({ variant: 'outline' })} href={`/reservations/new?property=${pid}&walkIn=1`}>Khách vãng lai</Link>
            <Link className={buttonVariants({ variant: 'outline' })} href={`/hk/minibar?property=${pid}`}>Ghi minibar</Link>
            <Link className={buttonVariants()} href={`/reservations/new?property=${pid}`}><Plus className="size-4" />Đặt phòng mới</Link>
          </>
        }
      />
      <PropertyChips items={properties} active={pid} href={(id) => href({ property: id })} />
      {/* Ca thu ngân quầy lễ tân: tiền đầu ca, thu theo hình thức, đếm tiền và chênh lệch khi giao ca */}
      <ShiftBar propertyId={pid} shift={shift} handover={handover} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Khách đến" value={`${s.arrivalsCheckedIn}/${s.arrivals}`} sub={s.noShows ? `${s.noShows} không đến` : 'đã nhận / tổng'} />
        <Stat label="Khách đi" value={`${s.departuresCheckedOut}/${s.departures}`} sub="đã trả / tổng" />
        <Stat label="Ở tiếp" value={s.stayovers} sub="đặt phòng" />
        <Stat label="Khách qua đêm" value={s.guestsTonight} sub="người lớn và trẻ em" />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <LinkTabs className="sm:flex-1" active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: href({ tab: k }), count: m[k].length }))} />
        <form className="flex items-center gap-2 text-sm" action="/front-desk">
          <input type="hidden" name="property" value={pid} />
          <input type="hidden" name="tab" value={tab} />
          <label className="sr-only" htmlFor="fd-date">Ngày</label>
          <DateInput id="fd-date" name="date" defaultValue={m.date} className="h-11 rounded-md border border-input bg-card px-2" />
          <button className={buttonVariants({ variant: 'outline', size: 'sm' })}>Xem</button>
          {!isToday && <Link className="text-xs underline" href={href({ date: null })}>Về hôm nay</Link>}
        </form>
      </div>
      {rows.length === 0 ? (
        <EmptyState title={tab === 'arrivals' ? 'Không có khách đến ngày này' : tab === 'departures' ? 'Không có khách đi ngày này' : 'Không có khách ở tiếp'} description="Đặt phòng mới hoặc nhận khách vãng lai bằng các nút phía trên." />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((r) => (
            <Row key={r.id} r={r} tab={tab} canAct={isToday} />
          ))}
        </ul>
      )}
      {/* Thanh thao tác chính trên điện thoại; máy tính đã có nút ở đầu trang */}
      <ActionBar className="sm:hidden">
        <Link className={cn(buttonVariants({ variant: 'outline' }), 'h-11')} href={`/reservations/new?property=${pid}&walkIn=1`}>Vãng lai</Link>
        <Link className={cn(buttonVariants(), 'h-11')} href={`/reservations/new?property=${pid}`}><Plus className="size-4" />Đặt phòng</Link>
      </ActionBar>
    </div>
  );
}

function Row({ r, tab, canAct }: { r: MovementRow; tab: Tab; canAct: boolean }) {
  const pax = `${r.adults} NL${r.children ? ` · ${r.children} TE` : ''}`;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 sm:flex-nowrap">
      <div className="w-16 shrink-0 text-center">
        <div className="text-lg font-semibold tabular-nums">{r.rooms.join(', ') || '–'}</div>
        <div className="text-2xs text-muted-foreground">phòng</div>
      </div>
      <Link href={`/reservations/${r.id}`} className="min-w-0 flex-1 hover:underline">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{r.guest}</span>
          <StatusBadge status={r.status} />
        </div>
        <div className="text-xs text-muted-foreground sm:truncate">
          {r.code} · {dm(r.checkIn)} → {dm(r.checkOut)} ({r.nights} đêm) · {pax} · {r.agent ?? codeLabel(r.channel)}
          {r.event && ` · ${r.event}`}
        </div>
        {r.note && <div className="truncate text-xs text-muted-foreground">Ghi chú: {r.note}</div>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <MealBadge plan={r.mealPlan} />
          {r.overbooked ? <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">Bán vượt, chưa xếp phòng</span> : tab === 'arrivals' && r.status === 'CONFIRMED' && <RoomReadiness rooms={r.roomStatus} />}
          {tab === 'departures' && r.status === 'CHECKED_IN' && r.departureCheck && (
            r.departureCheck.every((d) => d.checkedAt)
              ? <span className={cn('rounded-full px-2 py-0.5 text-xs', r.departureCheck.some((d) => d.result === 'CHARGED') ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800')} title={r.departureCheck.map((d) => `${d.number}: ${d.by ?? ''}${d.note ? ` · ${d.note}` : ''}`).join('\n')}>{r.departureCheck.some((d) => d.result === 'CHARGED') ? 'Buồng phòng đã kiểm: có minibar / bồi thường trên folio' : 'Buồng phòng đã kiểm: không dùng gì'}</span>
              : r.departureCheck.some((d) => !d.checkedAt && d.requestedAt)
                ? <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs text-sky-900">Đang chờ buồng phòng kiểm: {r.departureCheck.filter((d) => !d.checkedAt).map((d) => d.number).join(', ')}</span>
                : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900">Chưa kiểm phòng: {r.departureCheck.filter((d) => !d.checkedAt).map((d) => d.number).join(', ')}</span>
          )}
        </div>
      </Link>
      {canAct && (r.overbooked ? <Link href={`/reservations/${r.id}`} className={ui.small}>Xếp phòng</Link> : <RowActions id={r.id} code={r.code} status={r.status} tab={tab} rooms={r.roomStatus} inspect={r.departureCheck ? { unchecked: r.departureCheck.filter((d) => !d.checkedAt).map((d) => d.number), requested: r.departureCheck.some((d) => !d.checkedAt && !!d.requestedAt) } : undefined} />)}
    </li>
  );
}
