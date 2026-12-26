import { hasRooms, codeLabel, plainText } from '@lc/shared';
import Link from 'next/link';
import { BarChart3, ChevronLeft, ChevronRight } from 'lucide-react';
import { type Grid, type GridReservation, type GridRoom, type NightState, type Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips, propertyStyle } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { dmy, money } from '@/lib/format';
import { HK_VI } from '@/lib/notice';
import { cn } from '@/lib/utils';
import { TapeDrag, type DragRoom } from './drag-client';
import { TapeFind } from './find-client';

/** Ô không có khách: trống hoặc các trạng thái khoá. */
const EMPTY: Record<Exclude<NightState, 'OCCUPIED'>, { cls: string; label: string }> = {
  FREE: { cls: '', label: 'Trống' },
  VIRTUAL_BLOCK: { cls: 'bg-[repeating-linear-gradient(45deg,hsl(var(--muted)),hsl(var(--muted))_4px,hsl(var(--card))_4px,hsl(var(--card))_8px)]', label: 'Khoá do bán nguyên căn' },
  LINKED_UNAVAILABLE: { cls: 'bg-warning/15', label: 'Nguyên căn không bán được (phòng con đã có khách)' },
  OUT_OF_ORDER: { cls: 'bg-room-ooo/20', label: 'Hỏng, không bán' },
};
/** Phòng giao cho khách được ngay (cùng quy tắc nhận phòng) */
const READY = ['CLEAN', 'INSPECTED'];
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const RANGES = [14, 30];

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const nightsOf = (r: GridReservation) => Math.round((Date.parse(r.checkOut) - Date.parse(r.checkIn)) / 864e5);
/** Tên hiển thị trên thanh: bỏ danh xưng và mã đoàn dán kèm tên. */
/** Bỏ loại hình doanh nghiệp cho gọn: CÔNG TY TNHH TRUST JOURNEY -> TRUST JOURNEY. */
const shortSource = (s: string) => s.replace(/^(CÔNG TY|CTY)\s+(TNHH|CỔ PHẦN|CP)(\s+MTV)?\s+/i, '');
const shortName = (g: string) => g.replace(/^(MRS?\.?|MS\.?|MISS|MR)\s+/i, '').replace(/\s+-\s+\S+$/, '').replace(/\s+\+\s*EB$/i, '').trim();

type Segment = { start: number; span: number; state: NightState; reservation: GridReservation | null };

/** Gộp các đêm liền nhau của cùng một đặt phòng thành một thanh. */
function segments(room: GridRoom): Segment[] {
  const out: Segment[] = [];
  room.nights.forEach((n, i) => {
    const last = out[out.length - 1];
    if (last && n.state === 'OCCUPIED' && last.state === 'OCCUPIED' && last.reservation && n.reservation?.id === last.reservation.id) last.span++;
    else out.push({ start: i, span: 1, state: n.state, reservation: n.reservation });
  });
  return out;
}

export default async function TapeChart(
  props: { searchParams: Promise<{ property?: string; from?: string; days?: string; type?: string }> }
) {
  const searchParams = await props.searchParams;
  const properties = await api<Property[]>('/properties').catch(() => [] as Property[]);
  const pid = properties.find((p) => hasRooms(p.kind) && p.id === searchParams.property)?.id ?? properties.find((p) => hasRooms(p.kind))?.id ?? 'LE_BOUTIQUE';
  const prop = properties.find((p) => p.id === pid);
  const bd = prop?.businessDate.slice(0, 10);
  const from = searchParams.from ?? (bd ? addDays(bd, -1) : new Date().toISOString().slice(0, 10));
  const days = RANGES.includes(Number(searchParams.days)) ? Number(searchParams.days) : 14;
  const to = addDays(from, days);
  const ps = propertyStyle(pid);
  const grid = await api<Grid>(`/properties/${pid}/grid?from=${from}&to=${to}`).catch(() => null);
  const q = (o: { from?: string; days?: number; type?: string | null }) => {
    const p = new URLSearchParams({ property: pid, from: o.from ?? from, days: String(o.days ?? days) });
    const t = o.type === undefined ? searchParams.type : o.type;
    if (t) p.set('type', t);
    return `/tape-chart?${p}`;
  };

  // Nhóm phòng theo hạng, mỗi nhóm có dòng số phòng trống từng đêm
  const allRooms = grid?.rooms ?? [];
  const typeList = [...new Map(allRooms.map((r) => [r.roomType.code, r.roomType])).values()];
  const rooms = searchParams.type ? allRooms.filter((r) => r.roomType.code === searchParams.type) : allRooms;
  const groups = typeList.filter((t) => rooms.some((r) => r.roomType.code === t.code)).map((t) => ({ type: t, rooms: rooms.filter((r) => r.roomType.code === t.code) }));
  const dates = allRooms[0]?.nights.map((n) => n.date) ?? [];
  // Công suất tính như Sơ đồ phòng: bỏ phòng nội bộ, và đêm nào hỏng phòng thì bỏ phòng đó khỏi mẫu số
  const sellable = allRooms.filter((r) => r.kind !== 'WHOLE_VILLA' && r.roomType.isSellable !== false);
  const forSale = dates.map((_, i) => sellable.filter((r) => r.nights[i].state !== 'OUT_OF_ORDER').length);
  const occ = dates.map((_, i) => sellable.filter((r) => r.nights[i].state === 'OCCUPIED').length);
  const free = (list: GridRoom[], i: number) => list.filter((r) => r.nights[i].state === 'FREE').length;

  // dữ liệu gọn cho kéo thả: phòng nào trống đêm nào
  const dragRooms: DragRoom[] = allRooms.map((r) => ({ id: r.id, number: r.number, hk: r.hkStatus, typeId: r.roomType.id, typeName: r.roomType.name, nights: r.nights.map((n) => (n.state === 'FREE' ? null : n.reservation ? `R:${n.reservation.id}` : n.state)) }));

  const cellW = days > 14 ? 'min-w-10' : 'min-w-14 sm:min-w-16';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Lịch phòng</h1>
          <p className="text-sm text-muted-foreground">{dmy(from)} đến {dmy(addDays(to, -1))} · {sellable.length} phòng bán được</p>
        </div>
        <div className="-mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&>*]:shrink-0">
          <Link aria-label="Lùi 7 ngày" className={buttonVariants({ variant: 'outline', size: 'icon' })} href={q({ from: addDays(from, -7) })}><ChevronLeft className="size-4" /></Link>
          <Link className={buttonVariants({ variant: 'outline' })} href={q({ from: bd ? addDays(bd, -1) : undefined })}>Hôm nay</Link>
          <Link aria-label="Tới 7 ngày" className={buttonVariants({ variant: 'outline', size: 'icon' })} href={q({ from: addDays(from, 7) })}><ChevronRight className="size-4" /></Link>
          {RANGES.map((n) => (
            <Link key={n} href={q({ days: n })} aria-current={n === days ? 'page' : undefined} className={cn(buttonVariants({ variant: n === days ? 'default' : 'outline' }))}>{n} ngày</Link>
          ))}
          <Link className={cn(buttonVariants({ variant: 'outline' }), 'hidden sm:inline-flex')} href={`/dashboard?property=${pid}`}><BarChart3 className="size-4" />Báo cáo</Link>
        </div>
      </div>
      <PropertyChips items={properties.filter((p) => hasRooms(p.kind))} active={pid} href={(id) => `/tape-chart?property=${id}&days=${days}`} />
      {typeList.length > 1 && (
        <nav aria-label="Lọc hạng phòng" className="-mx-4 flex gap-2 overflow-x-auto px-4 text-sm [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
          <Link href={q({ type: null })} aria-current={!searchParams.type ? 'page' : undefined} className={cn('inline-flex h-11 shrink-0 items-center rounded-full border px-3', !searchParams.type ? 'border-foreground font-medium' : 'bg-card hover:bg-muted')}>Tất cả hạng</Link>
          {typeList.map((t) => (
            <Link key={t.code} href={q({ type: t.code })} aria-current={searchParams.type === t.code ? 'page' : undefined} className={cn('inline-flex h-11 shrink-0 items-center rounded-full border px-3', searchParams.type === t.code ? 'border-foreground font-medium' : 'bg-card hover:bg-muted')}>{t.name}</Link>
          ))}
        </nav>
      )}
      {!grid ? (
        <Alert variant="destructive">Không tải được lịch phòng. Kiểm tra máy chủ API đang chạy rồi tải lại trang.</Alert>
      ) : (
        <TapeDrag dates={dates} bd={bd} rooms={dragRooms} className="scroll-table -mx-4 max-h-[75vh] overflow-auto border-y bg-card sm:mx-0 sm:rounded-xl sm:border">
          <table className="group/tape w-full table-fixed border-separate border-spacing-0 text-xs" style={{ minWidth: 96 + dates.length * (days > 14 ? 44 : 64) }}>
            <colgroup>
              <col className="w-24 sm:w-40" />
              {dates.map((d) => <col key={d} />)}
            </colgroup>
            <thead className="sticky top-0 z-20">
              <tr className="bg-muted">
                <th className="sticky left-0 !z-40 border-b bg-muted py-1 pl-2 pr-1 text-left font-medium"><span className="flex items-center justify-between gap-1">Phòng<TapeFind propertyId={pid} view={`${pid}|${from}|${days}|${searchParams.type ?? ''}`} /></span></th>
                {dates.map((d) => {
                  const wd = new Date(d + 'T00:00:00Z').getUTCDay();
                  const isToday = d === bd;
                  return (
                    <th key={d} className={cn(cellW, 'border-b border-l p-1 font-normal', (wd === 0 || wd === 6) && 'bg-secondary', isToday && 'bg-primary text-primary-foreground')}>
                      <div className={cn('text-2xs', isToday ? 'opacity-90' : 'text-muted-foreground')}>{isToday && days <= 14 ? 'Hôm nay' : WD[wd]}</div>
                      <div className="font-medium tabular-nums">{d.slice(8)}/{d.slice(5, 7)}</div>
                    </th>
                  );
                })}
              </tr>
              <tr className="bg-card">
                <th className="sticky left-0 z-30 border-b bg-card p-2 text-left text-2xs font-medium text-muted-foreground">Công suất</th>
                {dates.map((d, i) => {
                  const pct = forSale[i] ? Math.round((occ[i] / forSale[i]) * 100) : 0;
                  return (
                    <th key={d} title={`${occ[i]}/${forSale[i]} phòng có khách`} className={cn('border-b border-l px-1 py-1 text-2xs font-medium tabular-nums', d === bd && 'bg-primary/5')}>
                      <div className="mx-auto mb-0.5 h-1 w-full rounded-full bg-muted"><div className={cn('h-1 rounded-full', ps.dot)} style={{ width: `${pct}%` }} /></div>
                      {pct}%
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <Group key={g.type.code} pid={pid} name={g.type.name} rooms={g.rooms} dates={dates} bd={bd} free={free} ps={ps} ob={grid.overbooked?.[g.type.id] ?? {}} obList={(grid.overbookings ?? []).filter((x) => x.roomTypeId === g.type.id)} />
              ))}
            </tbody>
          </table>
        </TapeDrag>
      )}
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground" aria-label="Chú thích">
        <li className="flex items-center gap-2"><span className={cn('inline-block h-3 w-6 rounded', ps.solid)} />Đang ở</li>
        <li className="flex items-center gap-2"><span className={cn('inline-block h-3 w-6 rounded border-l-4', ps.soft, ps.border)} />Sắp đến (đã xác nhận)</li>
        <li className="flex items-center gap-2"><span className="inline-block h-3 w-6 rounded bg-muted" />Đã trả phòng</li>
        {(['VIRTUAL_BLOCK', 'OUT_OF_ORDER'] as const).map((k) => (
          <li key={k} className="flex items-center gap-2"><span className={cn('inline-block h-3 w-6 rounded border', EMPTY[k].cls)} />{EMPTY[k].label}</li>
        ))}
        <li>Bấm vào thanh để mở đặt phòng; bấm ô trống để đặt phòng đó.</li>
        <li>Đổi phòng: giữ thanh rồi kéo sang dòng phòng khác (điện thoại: giữ nửa giây rồi kéo). Kéo ô &quot;+N vượt&quot; vào phòng trống để xếp phòng.</li>
      </ul>
    </div>
  );
}

function Group({ pid, name, rooms, dates, bd, free, ps, ob, obList }: { pid: string; name: string; rooms: GridRoom[]; dates: string[]; bd?: string; free: (l: GridRoom[], i: number) => number; ps: ReturnType<typeof propertyStyle>; ob: Record<string, number>; obList: NonNullable<Grid['overbookings']> }) {
  return (
    <>
      <tr className="bg-muted/50">
        <th className="sticky left-0 z-10 border-b bg-muted p-2 text-left text-xs font-semibold">
          <span className="line-clamp-3 sm:line-clamp-2" title={name}>{name}</span>
          <span className="block text-2xs font-normal text-muted-foreground">{rooms.length} phòng · số còn trống</span>
        </th>
        {dates.map((d, i) => {
          const f = free(rooms, i);
          const n = ob[d] ?? 0;
          // bán vượt chưa xếp phòng: hiện "+N vượt", bấm mở đặt phòng đầu tiên của đêm đó để xếp phòng hoặc chuyển khách
          const first = n ? obList.find((x) => x.checkIn <= d && x.checkOut > d) : undefined;
          return (
            <td key={d} className={cn('border-b border-l text-center text-2xs font-medium tabular-nums', f === 0 ? 'text-destructive' : 'text-muted-foreground', d === bd && 'bg-primary/5')}>
              {f}
              {n > 0 && first && <Link href={`/reservations/${first.id}`} draggable={false} {...(first.rooms === 1 && (!bd || first.checkIn >= bd) ? { 'data-drag': 'ob', 'data-res': first.id, 'data-ci': first.checkIn, 'data-co': first.checkOut, 'data-type': first.roomTypeId ?? '', 'data-label': `${first.code} · ${first.guest}` } : {})} title={obList.filter((x) => x.checkIn <= d && x.checkOut > d).map((x) => `${x.code} · ${x.guest}`).join('\n')} className="block select-none rounded bg-warning/15 px-0.5 text-warning [-webkit-touch-callout:none] hover:underline data-[dragging]:opacity-50">+{n} vượt</Link>}
            </td>
          );
        })}
      </tr>
      {rooms.map((r) => (
        <tr key={r.id} data-room={r.id} className="group/row data-[drop=bad]:bg-destructive/10 data-[drop=ok]:bg-success/15">
          <th data-find={plainText(r.number)} className={cn('sticky left-0 z-10 border-b border-l-4 bg-card p-2 text-left font-medium data-[found]:!bg-gold-soft group-hover/row:bg-muted group-data-[drop=bad]/row:bg-destructive/15 group-data-[drop=ok]/row:bg-success/25', ps.border, r.kind === 'VILLA_ROOM' && 'pl-5 font-normal')}>
            <span className="tabular-nums">{r.number}</span>
            {!READY.includes(r.hkStatus) && <span className="ml-1 text-2xs font-normal text-muted-foreground" title={`Buồng phòng: ${HK_VI[r.hkStatus] ?? r.hkStatus}`}>{HK_VI[r.hkStatus] ?? r.hkStatus}</span>}
          </th>
          {segments(r).map((s) => {
            const d = dates[s.start];
            const today = bd && dates.slice(s.start, s.start + s.span).includes(bd);
            if (s.state !== 'OCCUPIED' || !s.reservation) {
              const st = EMPTY[s.state as Exclude<NightState, 'OCCUPIED'>] ?? EMPTY.FREE;
              if (s.state === 'FREE' && (!bd || addDays(d, s.span) > bd)) {
                // ô trống: bấm để tạo đặt phòng cho đúng phòng, từ ngày bấm (không trước ngày kinh doanh)
                const start = bd && d < bd ? bd : d;
                return (
                  <td key={d} colSpan={s.span} className={cn('h-12 border-b border-l p-0 sm:h-10', st.cls, today && 'bg-primary/5')}>
                    <Link href={`/reservations/new?property=${pid}&room=${r.id}&checkIn=${start}&checkOut=${addDays(start, 1)}`} aria-label={`Đặt phòng ${r.number} từ ${dmy(start)}`} title={`Đặt phòng ${r.number} từ ${dmy(start)}`} className="block h-full w-full hover:bg-primary/10 focus-visible:bg-primary/10" />
                  </td>
                );
              }
              return <td key={d} colSpan={s.span} title={st.label} className={cn('h-12 border-b border-l sm:h-10', st.cls, today && s.state === 'FREE' && 'bg-primary/5')} />;
            }
            const res = s.reservation;
            const cut = { left: res.checkIn < d, right: res.checkOut > addDays(dates[s.start + s.span - 1], 1) };
            const tip = [`${res.code} · ${res.guest}`, `${dmy(res.checkIn)} → ${dmy(res.checkOut)} (${nightsOf(res)} đêm) · ${res.pax} khách`, `Nguồn: ${codeLabel(res.source)}`, `Giá/đêm: ${money(res.ratePerNight)}`].join('\n');
            const movable = (res.status === 'CONFIRMED' || res.status === 'TENTATIVE' || res.status === 'CHECKED_IN') && !!res.reservationRoomId && (!bd || res.checkOut > bd);
            const drag = movable ? { 'data-drag': 'res', 'data-res': res.id, 'data-rr': res.reservationRoomId, 'data-status': res.status, 'data-ci': res.checkIn, 'data-co': res.checkOut, 'data-room': r.id, 'data-rate': res.ratePerNight, 'data-label': `${res.code} · ${shortName(res.guest)}` } : {};
            const look =
              res.status === 'CHECKED_IN' ? ps.solid : res.status === 'CHECKED_OUT' ? 'bg-muted text-muted-foreground' : cn(ps.soft, ps.border, 'border-l-4 text-foreground');
            return (
              <td key={d} colSpan={s.span} className={cn('h-12 border-b border-l px-0.5 py-px sm:h-10 sm:p-0.5', today && 'bg-primary/5')}>
                <Link href={`/reservations/${res.id}`} draggable={false} data-find={plainText(`${res.guest} ${res.code} ${res.source}`)} {...drag} title={movable ? `${tip}\nGiữ và kéo sang phòng khác để đổi phòng` : tip} aria-label={tip.replace(/\n/g, '. ')} className={cn('flex h-full min-w-0 flex-col justify-center overflow-hidden px-1.5 leading-tight transition-opacity hover:brightness-95 group-data-[finding]/tape:opacity-30 data-[found]:!opacity-100 data-[found=current]:ring-[3px] data-[found=current]:ring-gold group-has-[th[data-found]]/row:!opacity-100 data-[dragging]:opacity-50 data-[dragging]:ring-2 data-[dragging]:ring-primary', movable && 'cursor-grab select-none [-webkit-touch-callout:none]', look, cut.left ? 'rounded-r-md' : 'rounded-md', cut.right && 'rounded-r-none')}>
                  <span className="truncate font-medium">{cut.left && '‹ '}{shortName(res.guest)}</span>
                  {s.span > 1 && <span className="hidden truncate text-2xs opacity-80 sm:block">{shortSource(codeLabel(res.source))} · {res.pax} khách</span>}
                </Link>
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
