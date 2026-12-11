import Link from 'next/link';
import type { HotelStatus, HotelStatusRoom, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';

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
const HK_VI: Record<HotelStatusRoom['hkStatus'], string> = { CLEAN: 'Sạch', INSPECTED: 'Đã kiểm', DIRTY: 'Bẩn', CLEANING: 'Đang dọn', OUT_OF_ORDER: 'Hỏng', OUT_OF_SERVICE: 'Tạm ngừng' };
const HK_DOT: Record<HotelStatusRoom['hkStatus'], string> = { CLEAN: 'bg-room-clean', INSPECTED: 'bg-room-inspected', DIRTY: 'bg-room-dirty', CLEANING: 'bg-room-dirty/30 ring-1 ring-inset ring-room-dirty', OUT_OF_ORDER: 'bg-room-ooo', OUT_OF_SERVICE: 'bg-room-oos' };
const FRONT_VI: Record<HotelStatusRoom['frontStatus'], string> = { VACANT: 'Trống', OCCUPIED: 'Có khách', ARRIVAL: 'Khách đến', DUE_OUT: 'Khách đi', DUE_OUT_ARRIVAL: 'Đi và đến', OUT_OF_ORDER: 'Hỏng' };
/** Tầng = phần số trừ 2 chữ số cuối (101 → tầng 1, A201 → khu A tầng 2); phòng không theo quy ước này gom vào "Khác". */
const floorOf = (n: string) => {
  const m = /^([A-Za-z]*)-?(\d{1,2})(\d{2})$/.exec(n);
  if (!m) return 'Khác';
  return m[1] ? `Khu ${m[1].toUpperCase()}, tầng ${Number(m[2])}` : `Tầng ${Number(m[2])}`;
};

/** Hotel Status: toàn cảnh phòng của ngày kinh doanh, kết hợp lễ tân (có khách, đến, đi) và buồng phòng (sạch, bẩn, hỏng). */
export default async function HotelStatusPage({ searchParams }: { searchParams: { property?: string; f?: string } }) {
  const props = (await api<Property[]>('/properties').catch(() => [] as Property[])).filter((p) => p.kind !== 'SPA');
  const pid = props.find((p) => p.id === searchParams.property)?.id ?? props[0]?.id ?? 'LE_BOUTIQUE';
  const f: Filter = (Object.keys(MATCH) as Filter[]).includes(searchParams.f as Filter) ? (searchParams.f as Filter) : 'all';
  const hs = await api<HotelStatus>(`/properties/${pid}/hotel-status`).catch(() => null);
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
      <PageHeader title="Tình trạng phòng" description={`Ngày kinh doanh ${hs.businessDate.split('-').reverse().join('/')}`} />
      <PropertyChips items={props} active={pid} href={(id) => href({ property: id })} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Công suất đêm nay" value={`${s.occupancyPct}%`} sub={`${s.occupied}/${s.total - s.outOfOrder} phòng bán được`} />
        <Stat label="Khách đang ở" value={s.guests.adults + s.guests.children} sub={`${s.guests.adults} người lớn, ${s.guests.children} trẻ em`} />
        <Stat label="Khách đến" value={`${s.arrivals.done}/${s.arrivals.done + s.arrivals.due}`} sub={s.arrivalNotReady ? `${s.arrivalNotReady} phòng chưa sạch` : 'đã nhận / tổng'} tone={s.arrivalNotReady ? 'down' : undefined} />
        <Stat label="Khách đi" value={`${s.departures.done}/${s.departures.done + s.departures.due}`} sub="đã trả / tổng" />
      </div>

      <nav aria-label="Lọc phòng" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {chips.map(([k, label, n]) => (
          <Link key={k} href={href({ f: k })} aria-current={f === k ? 'page' : undefined} className={cn('flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm sm:h-9', f === k ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground')}>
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

      {rooms.length === 0 ? <EmptyState title="Không có phòng nào khớp bộ lọc" description="Chọn bộ lọc khác để xem phòng." /> : floors.map((fl) => (
        <section key={fl} className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground">{fl}</h2>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
            {rooms.filter((r) => floorOf(r.number) === fl).map((r) => <Tile key={r.id} r={r} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Tile({ r }: { r: HotelStatusRoom }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-1">
        <span className="font-display text-xl font-semibold leading-none tabular-nums">{r.number}</span>
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground"><span className={cn('size-2.5 rounded-full', HK_DOT[r.hkStatus])} aria-hidden />{HK_VI[r.hkStatus]}</span>
      </div>
      <div className="truncate text-[11px] text-muted-foreground">{r.roomType}</div>
      <div className="mt-auto space-y-0.5 pt-2 text-xs">
        {r.frontStatus !== 'VACANT' && <div className={cn('font-medium', r.frontStatus === 'OUT_OF_ORDER' ? 'text-room-ooo' : r.inHouse ? 'text-room-occupied' : 'text-foreground')}>{FRONT_VI[r.frontStatus]}</div>}
        {r.guest && <div className="truncate">{r.guest}</div>}
        {r.inHouse && <div className="tabular-nums text-muted-foreground">{r.inHouse.adults + r.inHouse.children} khách, đi {r.inHouse.checkOut.slice(8, 10)}/{r.inHouse.checkOut.slice(5, 7)}</div>}
      </div>
    </>
  );
  const cls = cn('flex min-h-[7.5rem] flex-col rounded-xl border bg-card p-3', r.inHouse && 'border-room-occupied/40 bg-room-occupied/5', r.frontStatus === 'OUT_OF_ORDER' && 'border-room-ooo/40 bg-room-ooo/5');
  return <li>{r.reservationId ? <Link href={`/reservations/${r.reservationId}`} className={cn(cls, 'transition-colors hover:border-primary')}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
}
