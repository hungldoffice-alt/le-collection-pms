import { hasRooms, codeLabel } from '@lc/shared';
import Link from 'next/link';
import { ChevronRight, Plus } from 'lucide-react';
import type { CashierShift, MovementRow, Movements, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { ActionBar, EmptyState, PageHeader } from '@/components/pms/layout';
import { RoomStatusBadge, StatusBadge } from '@/components/pms/status';
import { LinkTabs } from '@/components/ui/link-tabs';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { dmy, money, weekday } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MealBadge } from '../reservations/[id]/services-client';
import { RoomReadiness } from '@/components/pms/check-in';
import { movementSearchText } from '@/lib/front-desk';
import { DayNav } from './day-nav';
import { QuickFilterList } from './quick-filter';
import { RowActions } from './row-actions';
import { ShiftBar, type HandoverItem } from '../fnb/shift-client';

const TABS = [
  ['arrivals', 'Khách đến'],
  ['departures', 'Khách đi'],
  ['stayovers', 'Đang ở'],
] as const;
type Tab = (typeof TABS)[number][0];

/** Trạng thái đương nhiên của từng tab: không hiện nhãn, chỉ hiện nhãn khi khác (đã nhận, đã trả, không đến…) */
const EXPECTED: Record<Tab, string> = { arrivals: 'CONFIRMED', departures: 'CHECKED_IN', stayovers: 'CHECKED_IN' };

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
  const href = (o: { tab?: string; property?: string }) => {
    const p = new URLSearchParams({ property: o.property ?? pid, tab: o.tab ?? tab });
    if (searchParams.date) p.set('date', searchParams.date);
    return `/front-desk?${p}`;
  };
  const rows = m[tab];
  const s = m.summary;
  const counts: Record<Tab, { count: number | string; countLabel: string }> = {
    arrivals: { count: `${s.arrivalsCheckedIn}/${s.arrivals}`, countLabel: `đã nhận ${s.arrivalsCheckedIn} trên ${s.arrivals}` },
    departures: { count: `${s.departuresCheckedOut}/${s.departures}`, countLabel: `đã trả ${s.departuresCheckedOut} trên ${s.departures}` },
    stayovers: { count: s.stayovers, countLabel: `${s.stayovers} đặt phòng` },
  };

  return (
    <div className="space-y-4 pb-24 sm:pb-0">
      <PageHeader
        title="Quầy lễ tân"
        meta={<>Ngày kinh doanh {dmy(m.businessDate)}{!isToday && <> · đang xem {weekday(m.date)} {dmy(m.date)}</>} · {s.guestsTonight} khách qua đêm{s.noShows > 0 && <> · {s.noShows} không đến</>}</>}
        actionsFrom="sm"
        actions={
          <>
            <Link className={buttonVariants({ variant: 'outline' })} href={`/reservations/new?property=${pid}&walkIn=1`}>Khách vãng lai</Link>
            <Link className={buttonVariants({ variant: 'outline' })} href={`/hk/minibar?property=${pid}`}>Ghi minibar</Link>
            <Link className={buttonVariants()} href={`/reservations/new?property=${pid}`}><Plus className="size-4" />Đặt phòng mới</Link>
          </>
        }
      />
      <PropertyChips items={properties} active={pid} href={(id) => href({ property: id })} />
      {/* Ca thu ngân quầy lễ tân: tiền đầu ca, thu theo hình thức, đếm tiền và chênh lệch khi giao ca */}
      <ShiftBar propertyId={pid} shift={shift} handover={handover} />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <LinkTabs label="Danh sách khách" className="max-sm:gap-0 max-sm:[&>a]:px-1.5 sm:flex-1" active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: href({ tab: k }), ...counts[k] }))} />
        <DayNav property={pid} tab={tab} date={m.date} today={m.businessDate} />
      </div>
      {rows.length === 0 ? (
        <EmptyState title={tab === 'arrivals' ? 'Không có khách đến ngày này' : tab === 'departures' ? 'Không có khách đi ngày này' : 'Không có khách ở tiếp'} description="Bấm Đặt phòng để thêm khách, hoặc Vãng lai khi khách nhận phòng ngay." />
      ) : (
        <QuickFilterList
          key={`${pid}-${tab}-${m.date}`}
          searchHref={`/reservations?property=${pid}`}
          items={rows.map((r) => ({ id: r.id, text: movementSearchText(r), node: <Row r={r} tab={tab} canAct={isToday} /> }))}
        />
      )}
      {/* Thanh thao tác chính trên điện thoại; máy tính đã có nút ở đầu trang */}
      <ActionBar className="py-2 sm:hidden">
        <Link className={cn(buttonVariants({ variant: 'outline' }), 'px-2')} href={`/reservations/new?property=${pid}&walkIn=1`}>Vãng lai</Link>
        <Link className={cn(buttonVariants({ variant: 'outline' }), 'px-2')} href={`/hk/minibar?property=${pid}`}>Minibar</Link>
        <Link className={cn(buttonVariants(), 'px-2')} href={`/reservations/new?property=${pid}`}><Plus className="size-4" />Đặt phòng</Link>
      </ActionBar>
    </div>
  );
}

/**
 * Một dòng khách: bấm chỗ nào trên dòng cũng mở đặt phòng (liên kết ở tên khách phủ cả dòng), nút thao tác nằm trên lớp đó.
 * Lưới 3 cột: số phòng, tên + giờ, nút; dòng dưới là chi tiết và nhãn.
 */
function Row({ r, tab, canAct }: { r: MovementRow; tab: Tab; canAct: boolean }) {
  const todo = r.status === EXPECTED[tab];
  const pax = `${r.adults} NL${r.children ? ` · ${r.children} TE` : ''}`;
  const stay = tab === 'arrivals' ? `${r.nights} đêm, đi ${dmy(r.checkOut)}` : tab === 'departures' ? `${r.nights} đêm, từ ${dmy(r.checkIn)}` : `${dmy(r.checkIn)} → ${dmy(r.checkOut)} (${r.nights} đêm)`;
  const time = !todo ? '' : tab === 'arrivals' ? [r.eta && `Đến ${r.eta}`, r.arrivalFlight].filter(Boolean).join(' · ') : tab === 'departures' ? [r.etd && `Đi ${r.etd}`, r.departureFlight].filter(Boolean).join(' · ') : '';
  const car = todo && (tab === 'arrivals' ? r.pickup && 'Đón sân bay' : tab === 'departures' && r.dropoff && 'Tiễn sân bay');
  const owed = r.balance === undefined ? null : BigInt(r.balance);
  const check = tab === 'departures' && r.status === 'CHECKED_IN' ? r.departureCheck : undefined;
  const unchecked = check?.filter((d) => !d.checkedAt) ?? [];
  // Một phòng thì số phòng đã ở đầu dòng, không nhắc lại trong nhãn
  const which = (xs: { number: string }[]) => (r.rooms.length > 1 ? `: ${xs.map((d) => d.number).join(', ')}` : '');
  return (
    <li className={cn('relative grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 px-3 py-2.5 transition-colors hover:bg-accent/40 sm:grid-cols-[4rem_minmax(0,1fr)_auto_1.25rem] sm:gap-x-3', !todo && 'bg-muted/40')}>
      <div className="row-span-2 text-center">
        <div className="break-words text-base font-semibold tabular-nums sm:text-lg">{r.rooms.join(', ') || '–'}</div>
        <div className="hidden text-2xs text-muted-foreground sm:block">phòng</div>
      </div>
      <div className="flex min-w-0 flex-col gap-x-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Link href={`/reservations/${r.id}`} className="break-words font-medium after:absolute after:inset-0 after:content-[''] hover:underline">{r.guest}</Link>
        {!todo && <StatusBadge status={r.status} className="self-start sm:self-auto" />}
        {time && <span className="text-sm font-semibold tabular-nums text-primary">{time}</span>}
      </div>
      <div className="col-span-2 col-start-2 min-w-0 sm:col-span-1 sm:col-start-2">
        <div className="text-xs text-muted-foreground">
          {stay} · {pax} · {r.agent ?? codeLabel(r.channel)}<span className="hidden sm:inline"> · {r.code}</span>
          {r.event && ` · ${r.event}`}
        </div>
        {r.note && <div className="line-clamp-2 text-xs text-muted-foreground">Ghi chú: {r.note}</div>}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* Khách đi rồi thì gói ăn sáng không còn là việc của quầy */}
          {tab !== 'departures' && <MealBadge plan={r.mealPlan} />}
          {tab === 'arrivals' && (r.overbooked ? <Badge variant="warning">Bán vượt, chưa xếp phòng</Badge> : todo && <Readiness rooms={r.roomStatus} />)}
          {car && <Badge variant="outline">{car}</Badge>}
          {owed !== null && (owed > 0n ? <Badge variant="destructive">Còn nợ {money(owed)} đ</Badge> : owed < 0n ? <Badge variant="warning">Khách dư {money(-owed)} đ</Badge> : <Badge variant="success">Đã thu đủ</Badge>)}
          {check && (
            unchecked.length === 0
              ? <span title={check.map((d) => `${d.number}: ${d.by ?? ''}${d.note ? ` · ${d.note}` : ''}`).join('\n')}>{check.some((d) => d.result === 'CHARGED') ? <Badge variant="warning">Đã kiểm: có minibar / bồi thường</Badge> : <Badge variant="success">Đã kiểm: không dùng gì</Badge>}</span>
              : unchecked.some((d) => d.requestedAt)
                ? <Badge variant="info">Chờ buồng phòng kiểm{which(unchecked)}</Badge>
                : <Badge variant="warning">Chưa kiểm phòng{which(unchecked)}</Badge>
          )}
        </div>
      </div>
      {canAct && (r.overbooked ? <Link href={`/reservations/${r.id}`} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'relative z-10 col-start-3 row-start-1 sm:row-span-2')}>Xếp phòng</Link> : <RowActions id={r.id} code={r.code} status={r.status} tab={tab} rooms={r.roomStatus} inspect={r.departureCheck ? { unchecked: unchecked.map((d) => d.number), requested: unchecked.some((d) => !!d.requestedAt) } : undefined} />)}
      <ChevronRight className="hidden size-5 text-muted-foreground sm:col-start-4 sm:row-span-2 sm:row-start-1 sm:block" aria-hidden />
    </li>
  );
}

/** Phòng của khách sắp nhận đã sẵn sàng chưa, và lễ tân đã báo dọn gấp chưa */
function Readiness({ rooms }: { rooms: MovementRow['roomStatus'] }) {
  if (rooms.length === 1) {
    const [x] = rooms;
    if (x.ready) return <Badge variant="success">Đã sạch</Badge>;
    if (x.rushRequestedAt) return <Badge variant="info">{x.hkStatus === 'CLEANING' ? 'Đang dọn gấp' : 'Đã báo dọn gấp'}</Badge>;
    if (x.hkStatus === 'DIRTY') return <Badge variant="warning">Chưa sạch</Badge>;
    return <RoomStatusBadge status={x.hkStatus} />;
  }
  return <><RoomReadiness rooms={rooms} />{rooms.some((x) => !x.ready && x.rushRequestedAt) && <Badge variant="info">Đã báo dọn gấp</Badge>}</>;
}
