import { fmtDateTime, codeLabel } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { ReservationSearch } from './search-box';
import { GroupCardPicker } from './group-card-client';
import { Plus } from 'lucide-react';
import type { BookingCatalog, Property, ReservationList, WaitlistRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { EmptyState, Money, PageHeader } from '@/components/pms/layout';
import { StatusBadge } from '@/components/pms/status';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { dm } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

const VIEWS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'arriving', label: 'Đến 7 ngày tới' },
  { key: 'inhouse', label: 'Đang ở' },
  { key: 'pending', label: 'Chờ xác nhận' },
  { key: 'waitlist', label: 'Danh sách chờ' },
  { key: 'cancelled', label: 'Huỷ, không đến' },
] as const;
const STATUS_OPTS = [
  ['', 'Mọi trạng thái'],
  ['CONFIRMED', 'Đã xác nhận'],
  ['CHECKED_IN', 'Đang ở'],
  ['CHECKED_OUT', 'Đã trả phòng'],
  ['TENTATIVE', 'Chờ xác nhận'],
  ['WAITLIST', 'Danh sách chờ'],
  ['CANCELLED', 'Đã huỷ'],
  ['NO_SHOW', 'Không đến'],
] as const;
const DATE_FIELDS = [
  ['stay', 'Ngày lưu trú'],
  ['arrival', 'Ngày đến'],
  ['departure', 'Ngày đi'],
  ['created', 'Ngày đặt'],
] as const;
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

type SP = { property?: string; view?: string; q?: string; status?: string; dateField?: string; from?: string; to?: string; channel?: string; segment?: string; page?: string };

/** Danh sách đặt phòng: chế độ xem nhanh như ASTA, tìm theo mã / mã OTA / tên khách / số phòng, lọc theo ngày, trạng thái, nguồn. */
export default async function Reservations(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams;
  const properties = (await api<Property[]>('/properties').catch(() => [] as Property[])).filter((p) => hasRooms(p.kind));
  const prop = properties.find((p) => p.id === sp.property) ?? properties[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  const pid = prop.id;
  const bd = prop.businessDate.slice(0, 10);
  const view = VIEWS.some((v) => v.key === sp.view) ? sp.view! : sp.q || sp.status || sp.from || sp.to || sp.channel || sp.segment ? 'custom' : 'arriving';

  // Chế độ xem nhanh điền sẵn bộ lọc; người dùng lọc tay thì chuyển sang "custom"
  const preset: Partial<SP> =
    view === 'arriving' ? { dateField: 'arrival', from: bd, to: addDays(bd, 7), status: 'CONFIRMED,TENTATIVE' }
    : view === 'inhouse' ? { status: 'CHECKED_IN' }
    : view === 'pending' ? { status: 'TENTATIVE' }
    : view === 'waitlist' ? { status: 'WAITLIST' }
    : view === 'cancelled' ? { status: 'CANCELLED,NO_SHOW', dateField: 'created', from: addDays(bd, -30), to: bd }
    : {};
  const f = { ...preset, ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== 'view' && k !== 'property')) } as SP;
  const page = Math.max(0, Number(sp.page) || 0);
  const qs = new URLSearchParams({ size: '50', page: String(page) });
  for (const k of ['q', 'status', 'dateField', 'from', 'to', 'channel', 'segment'] as const) if (f[k]) qs.set(k, f[k]!);
  const [list, cat] = await Promise.all([
    api<ReservationList>(`/properties/${pid}/reservations?${qs}`).catch((e: Error) => e),
    api<BookingCatalog>(`/properties/${pid}/booking-catalog`).catch(() => null),
  ]);
  const wl = view === 'waitlist' ? await api<WaitlistRow[]>(`/properties/${pid}/waitlist`).catch(() => null) : null;
  const link = (o: Partial<SP>) => {
    const p = new URLSearchParams({ property: pid });
    for (const [k, v] of Object.entries(o)) if (v) p.set(k, String(v));
    return `/reservations?${p}`;
  };
  const pageLink = (n: number) => {
    const p = new URLSearchParams(Object.entries({ ...sp, property: pid, page: String(n) }).filter(([, v]) => v) as [string, string][]);
    return `/reservations?${p}`;
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Đặt phòng" meta={`${prop.name} · ngày kinh doanh ${dm(bd)}`} actions={<Link className={buttonVariants()} href={`/reservations/new?property=${pid}`}><Plus className="size-4" />Đặt phòng mới</Link>} />
      <PropertyChips items={properties} active={pid} href={(id) => `/reservations?property=${id}&view=${view === 'custom' ? 'all' : view}`} />
      <nav aria-label="Chế độ xem" className="-mx-4 flex gap-2 overflow-x-auto px-4 text-sm [scrollbar-width:none] sm:mx-0 sm:px-0">
        {VIEWS.map((v) => (
          <Link key={v.key} href={link({ view: v.key })} aria-current={view === v.key ? 'page' : undefined} className={cn('inline-flex h-11 shrink-0 items-center rounded-full border px-3', view === v.key ? 'border-foreground font-medium' : 'bg-card hover:bg-muted')}>{v.label}</Link>
        ))}
      </nav>
      <Suspense>
        <ReservationSearch initial={sp.q ?? ''} />
      </Suspense>
      <form action="/reservations" className="grid grid-cols-2 gap-2 rounded-xl border bg-card p-3 text-sm sm:grid-cols-3 lg:grid-cols-7">
        <input type="hidden" name="property" value={pid} />
        {sp.q && <input type="hidden" name="q" value={sp.q} />}
        <select name="status" defaultValue={f.status?.includes(',') ? '' : f.status ?? ''} className={ui.input} aria-label="Trạng thái">
          {STATUS_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select name="dateField" defaultValue={f.dateField ?? 'stay'} className={ui.input} aria-label="Lọc theo ngày">
          {DATE_FIELDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <DateInput name="from" defaultValue={f.from} className={ui.input} aria-label="Từ ngày" />
        <DateInput name="to" defaultValue={f.to} className={ui.input} aria-label="Đến ngày" />
        <select name="channel" defaultValue={f.channel ?? ''} className={ui.input} aria-label="Nguồn">
          <option value="">Mọi nguồn</option>
          {cat?.sources.map((s) => <option key={s.id} value={s.name}>{codeLabel(s.name)}</option>)}
        </select>
        <div className="flex gap-2">
          <button className={cn(ui.primary, 'flex-1')}>Lọc</button>
          <Link className={ui.ghost} href={link({ view: 'all' })}>Xoá</Link>
        </div>
      </form>
      {wl && wl.length > 0 && (
        <section className="rounded-xl border bg-card">
          <h2 className="p-3 pb-1 text-sm font-medium">Danh sách chờ và phòng trống hiện có</h2>
          <ul className="divide-y text-sm">
            {wl.map((w) => (
              <li key={w.id}>
                <Link href={`/reservations/${w.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-muted/50">
                  <span><span className="font-medium">{w.guest}</span> <span className="text-xs text-muted-foreground">{w.code} · {dm(w.checkIn)} → {dm(w.checkOut)} · {w.rooms} phòng {w.roomType?.name ?? ''}</span></span>
                  <span className={cn('text-xs', w.canConfirm ? 'font-medium text-success' : 'text-muted-foreground')}>{w.canConfirm ? `Đã có ${w.available} phòng trống, xác nhận được` : `Còn ${w.available} phòng trống`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {list instanceof Error ? (
        <Alert variant="destructive">{list.message}</Alert>
      ) : list.rows.length === 0 ? (
        <EmptyState title={f.q ? `Không có đặt phòng khớp “${f.q}”` : 'Không có đặt phòng khớp bộ lọc'} description={f.q ? 'Thử mã OTA, số phòng hoặc một phần tên khách. Đặt phòng ở cơ sở khác: đổi cơ sở ở trên hoặc dùng Ctrl K để tìm cả chuỗi.' : 'Đổi khoảng ngày hoặc xoá bộ lọc để xem tất cả.'} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{list.total} đặt phòng{list.total > list.size && `, trang ${page + 1}/${Math.ceil(list.total / list.size)}`}. Tiền là giá gộp (đã gồm phí phục vụ 5% và VAT).</p>
            <GroupCardPicker propertyId={pid} rows={list.rows.filter((r) => ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'].includes(r.status)).map((r) => ({ id: r.id, code: r.code, guest: r.guest, agent: r.agent, rooms: r.rooms.map((x) => x.number).join(', '), checkIn: r.checkIn, checkOut: r.checkOut }))} />
          </div>
          {/* Điện thoại: thẻ; máy tính: bảng nhiều cột */}
          <ul className="divide-y rounded-xl border bg-card md:hidden">
            {list.rows.map((r) => (
              <li key={r.id}>
                <Link href={`/reservations/${r.id}`} className="block space-y-1 p-3">
                  <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{r.guest}</span><StatusBadge status={r.status} /></div>
                  <div className="text-xs text-muted-foreground">{r.code} · {r.rooms.map((x) => x.number).join(', ')} · {dm(r.checkIn)} → {dm(r.checkOut)} ({r.nights} đêm) · {r.agent ?? codeLabel(r.channel)}</div>
                  {r.optionUntil && <OptionHint until={r.optionUntil} reason={r.tentativeReason} />}
                  <div className="flex justify-between text-xs"><span>Tiền phòng <Money value={r.roomTotal} /></span>{r.balance !== '0' && <span>Còn nợ <Money value={r.balance} className="font-medium" /></span>}</div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="scroll-table hidden overflow-x-auto rounded-xl border bg-card md:block">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Mã</th>
                  <th className="px-3 py-2 font-medium">Khách</th>
                  <th className="px-3 py-2 font-medium">Trạng thái</th>
                  <th className="px-3 py-2 font-medium">Phòng</th>
                  <th className="px-3 py-2 font-medium">Nhận → Trả</th>
                  <th className="px-3 py-2 text-right font-medium">Đêm</th>
                  <th className="px-3 py-2 font-medium">Nguồn</th>
                  <th className="px-3 py-2 text-right font-medium">ADR</th>
                  <th className="px-3 py-2 text-right font-medium">Tiền phòng</th>
                  <th className="px-3 py-2 text-right font-medium">Còn nợ</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((r) => (
                  <tr key={r.id} className="border-t hover:bg-muted/50">
                    <td className="px-3 py-2"><Link className="font-medium underline-offset-2 hover:underline" href={`/reservations/${r.id}`}>{r.code}</Link>{r.agentRef && <div className="text-2xs text-muted-foreground">{r.agentRef}</div>}</td>
                    <td className="max-w-48 truncate px-3 py-2">{r.guest}<div className="text-2xs text-muted-foreground">{r.adults} NL{r.children ? ` · ${r.children} TE` : ''}{r.nationality ? ` · ${r.nationality}` : ''}</div></td>
                    <td className="px-3 py-2"><StatusBadge status={r.status} />{r.optionUntil && <OptionHint until={r.optionUntil} reason={r.tentativeReason} />}</td>
                    <td className="px-3 py-2 tabular-nums">{r.rooms.map((x) => x.number).join(', ')}<div className="text-2xs text-muted-foreground">{[...new Set(r.rooms.map((x) => x.type))].join(', ')}</div></td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{dm(r.checkIn)} → {dm(r.checkOut)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.nights}</td>
                    <td className="max-w-40 truncate px-3 py-2">{r.agent ?? codeLabel(r.channel)}{r.segment && <div className="text-2xs text-muted-foreground">{codeLabel(r.segment)}</div>}</td>
                    <td className="px-3 py-2 text-right"><Money value={r.adr} /></td>
                    <td className="px-3 py-2 text-right"><Money value={r.roomTotal} /></td>
                    <td className="px-3 py-2 text-right">{r.balance === '0' ? <span className="text-muted-foreground">0</span> : <Money value={r.balance} className="font-medium" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.total > list.size && (
            <div className="flex justify-between text-sm">
              {page > 0 ? <Link className={ui.ghost} href={pageLink(page - 1)}>Trang trước</Link> : <span />}
              {(page + 1) * list.size < list.total && <Link className={ui.ghost} href={pageLink(page + 1)}>Trang sau</Link>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Chờ xác nhận: hạn giữ chỗ; quá hạn thì báo đỏ (không tự huỷ, lễ tân xác nhận hoặc huỷ) */
function OptionHint({ until, reason }: { until: string; reason?: string | null }) {
  const over = Date.parse(until) < Date.now();
  return <div className={over ? 'text-2xs font-medium text-destructive' : 'text-2xs text-muted-foreground'}>{over ? 'Quá hạn giữ' : 'Giữ đến'} {fmtDateTime(until)}{reason ? ` · ${reason}` : ''}</div>;
}
