import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import type { HotelStatus, HotelStatusRoom, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { HK_DOT, HK_VI } from './labels';
import { RoomMap, type MapAccess } from './room-map';
import { ui } from '@/lib/ui';

type Filter = 'all' | 'vc' | 'vd' | 'occ' | 'arr' | 'dep' | 'blocked';
const clean = (r: HotelStatusRoom) => r.hkStatus === 'CLEAN' || r.hkStatus === 'INSPECTED';
const blocked = (r: HotelStatusRoom) => r.frontStatus === 'OUT_OF_ORDER' || r.hkStatus === 'OUT_OF_SERVICE';
const MATCH: Record<Filter, (r: HotelStatusRoom) => boolean> = {
  all: () => true,
  vc: (r) => !r.inHouse && !blocked(r) && clean(r),
  vd: (r) => !r.inHouse && !blocked(r) && !clean(r),
  occ: (r) => r.inHouse !== null,
  arr: (r) => r.frontStatus === 'ARRIVAL' || r.frontStatus === 'DUE_OUT_ARRIVAL',
  dep: (r) => r.frontStatus === 'DUE_OUT' || r.frontStatus === 'DUE_OUT_ARRIVAL',
  blocked,
};
/** Tầng = phần số trừ 2 chữ số cuối (101 → tầng 1, A201 → khu A tầng 2); phòng không theo quy ước này gom vào "Khác". */
const floorOf = (n: string) => {
  const m = /^([A-Za-z]*)-?(\d{1,2})(\d{2})$/.exec(n);
  if (!m) return 'Khác';
  return m[1] ? `Khu ${m[1].toUpperCase()}, tầng ${Number(m[2])}` : `Tầng ${Number(m[2])}`;
};

/** Hotel Status: toàn cảnh phòng của ngày kinh doanh, kết hợp lễ tân (có khách, đến, đi) và buồng phòng (sạch, bẩn, hỏng). */
export default async function HotelStatusPage(props0: { searchParams: Promise<{ property?: string; f?: string }> }) {
  const searchParams = await props0.searchParams;
  const props = (await api<Property[]>('/properties').catch(() => [] as Property[])).filter((p) => hasRooms(p.kind));
  const pid = props.find((p) => p.id === searchParams.property)?.id ?? props[0]?.id ?? 'LE_BOUTIQUE';
  const f: Filter = (Object.keys(MATCH) as Filter[]).includes(searchParams.f as Filter) ? (searchParams.f as Filter) : 'all';
  const [hs, me] = await Promise.all([api<HotelStatus>(`/properties/${pid}/hotel-status`).catch(() => null), api<Me>('/auth/me')]);
  const at = (roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid)));
  const perm = (code: string) => at(['ADMIN']) || !!me.perms?.some((p) => (p.propertyId === null || p.propertyId === pid) && p.codes.includes(code));
  const access: MapAccess = { front: at(['FRONT_OFFICE', 'MANAGER']), hk: at(['HOUSEKEEPING', 'FRONT_OFFICE', 'MANAGER']), inspect: at(['HOUSEKEEPING', 'MANAGER']), ooo: at(['FRONT_OFFICE', 'MANAGER']) && perm('HK.OOO') };
  const href = (o: { property?: string; f?: Filter }) => `/hotel-status?${new URLSearchParams({ property: o.property ?? pid, ...((o.f ?? f) !== 'all' ? { f: o.f ?? f } : {}) })}`;
  if (!hs) return <p className="text-destructive">Không tải được dữ liệu. Kiểm tra API đang chạy.</p>;
  const s = hs.summary;
  const rooms = hs.rooms.filter(MATCH[f]);
  const floors = [...new Set(rooms.map((r) => floorOf(r.number)))];
  const chips: [Filter, string, number][] = [
    ['all', 'Tất cả', s.total], ['vc', 'Trống sạch', s.vacantClean], ['vd', 'Trống bẩn', s.vacantDirty], ['occ', 'Có khách', s.occupied],
    ['arr', 'Khách đến', s.arrivals.due], ['dep', 'Khách đi', s.departures.due], ['blocked', 'Hỏng, tạm ngừng', s.outOfOrder + s.outOfService],
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Sơ đồ phòng" description={`Ngày kinh doanh ${hs.businessDate.split('-').reverse().join('/')}. Bấm vào phòng để nhận, trả phòng hoặc đổi trạng thái buồng.`} />
      <PropertyChips items={props} active={pid} href={(id) => href({ property: id })} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Công suất đêm nay" value={`${s.occupancyPct}%`} sub={`${s.sold}/${s.sellable} phòng, gồm khách sắp đến. Đang ở ${s.occupied} phòng`} />
        <Stat label="Khách đang ở" value={s.guests.adults + s.guests.children} sub={`${s.guests.adults} người lớn, ${s.guests.children} trẻ em`} />
        <Stat label="Khách đến" value={`${s.arrivals.done}/${s.arrivals.done + s.arrivals.due}`} sub={s.arrivalNotReady ? `${s.arrivalNotReady} phòng chưa sạch` : 'đã nhận / tổng'} tone={s.arrivalNotReady ? 'down' : undefined} />
        <Stat label="Khách đi" value={`${s.departures.done}/${s.departures.done + s.departures.due}`} sub="đã trả / tổng" />
      </div>

      <nav aria-label="Lọc phòng" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {chips.map(([k, label, n]) => (
          <Link key={k} href={href({ f: k })} aria-current={f === k ? 'page' : undefined} className={cn('flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm', f === k ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground')}>
            {label}<span className={cn('tabular-nums', f === k ? 'opacity-80' : 'text-muted-foreground')}>{n}</span>
          </Link>
        ))}
      </nav>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Chú thích">
        {(['INSPECTED', 'CLEAN', 'CLEANING', 'DIRTY', 'OUT_OF_SERVICE', 'OUT_OF_ORDER'] as const).map((k) => (
          <li key={k} className="flex items-center gap-1.5"><span className={cn('size-2.5 rounded-full', HK_DOT[k])} aria-hidden />{HK_VI[k]}</li>
        ))}
        <li className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-room-occupied/15 ring-1 ring-room-occupied/40" aria-hidden />Có khách</li>
      </ul>

      {rooms.length === 0 ? (
        <EmptyState title="Không có phòng nào khớp bộ lọc" description="Chọn bộ lọc khác để xem phòng." action={f !== 'all' ? <Link className={ui.ghost} href={href({ f: 'all' })}>Xem tất cả phòng</Link> : undefined} />
      ) : (
        <RoomMap floors={floors.map((name) => ({ name, rooms: rooms.filter((r) => floorOf(r.number) === name) }))} propertyId={pid} businessDate={hs.businessDate} access={access} />
      )}
    </div>
  );
}

