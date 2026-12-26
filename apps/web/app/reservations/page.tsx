import { fmtDateTime, codeLabel } from '@lc/shared';
import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { ReservationFilters } from './filters-client';
import { GroupCardPicker } from './group-card-client';
import { Plus } from 'lucide-react';
import type { BookingCatalog, Property, ReservationList, WaitlistRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { StatusBadge } from '@/components/pms/status';
import { buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { dm, dmy, money } from '@/lib/format';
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

  const rows = list instanceof Error ? [] : list.rows;
  const total = list instanceof Error ? 0 : list.total;
  const summary = list instanceof Error ? undefined : `${total} ${view === 'arriving' ? 'đặt phòng đến trong 7 ngày tới' : view === 'inhouse' ? 'đặt phòng đang ở' : view === 'pending' ? 'đặt phòng chờ xác nhận' : view === 'waitlist' ? 'đặt phòng trong danh sách chờ' : view === 'cancelled' ? 'đặt phòng huỷ hoặc không đến trong 30 ngày qua' : view === 'custom' ? 'đặt phòng khớp bộ lọc' : 'đặt phòng'}${total > (list as ReservationList).size ? `, trang ${page + 1} trên ${Math.ceil(total / (list as ReservationList).size)}` : ''}`;
  const groupCard = <GroupCardPicker propertyId={pid} rows={rows.filter((r) => ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'].includes(r.status)).map((r) => ({ id: r.id, code: r.code, guest: r.guest, agent: r.agent, rooms: r.rooms.map((x) => x.number).join(', '), checkIn: r.checkIn, checkOut: r.checkOut }))} />;
  // số ô lọc người dùng tự đặt (không tính bộ lọc sẵn của chế độ xem nhanh)
  const active = (['status', 'from', 'to', 'channel', 'segment'] as const).filter((k) => sp[k]).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Đặt phòng"
        description={summary}
        actions={<>{groupCard}<Link className={buttonVariants()} href={`/reservations/new?property=${pid}`}><Plus className="size-4" />Đặt phòng mới</Link></>}
        mobileAction={<Link className={buttonVariants()} href={`/reservations/new?property=${pid}`}><Plus className="size-4" />Đặt mới</Link>}
      />
      <PropertyChips items={properties} active={pid} href={(id) => `/reservations?property=${id}&view=${view === 'custom' ? 'all' : view}`} />
      <div className="flex flex-col gap-3 md:flex-col-reverse">
        <Suspense>
          <ReservationFilters q={sp.q ?? ''} active={active} values={{ status: f.status ?? '', dateField: f.dateField ?? '', from: f.from ?? '', to: f.to ?? '', channel: f.channel ?? '' }} statuses={STATUS_OPTS} dateFields={DATE_FIELDS} sources={cat?.sources.map((s) => [s.name, codeLabel(s.name)] as const) ?? []} />
        </Suspense>
        <nav aria-label="Chế độ xem" className={ui.chipRow}>
          {VIEWS.map((v) => <Link key={v.key} href={link({ view: v.key })} aria-current={view === v.key ? 'page' : undefined} className={ui.chip}>{v.label}</Link>)}
        </nav>
      </div>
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
        <EmptyState title={f.q ? `Không có đặt phòng khớp “${f.q}”` : 'Không có đặt phòng khớp bộ lọc'} description={f.q ? 'Thử mã OTA, số phòng hoặc một phần tên khách. Đặt phòng ở cơ sở khác: đổi cơ sở ở trên hoặc dùng Ctrl K để tìm cả chuỗi.' : 'Đổi khoảng ngày hoặc xoá bộ lọc để xem tất cả.'} action={view !== 'all' ? <Link className={ui.ghost} href={link({ view: 'all' })}>Xem tất cả đặt phòng</Link> : undefined} />
      ) : (
        <>
          {/* Điện thoại: thẻ; máy tính: bảng */}
          <ul className="space-y-3 md:hidden">
            {list.rows.map((r) => (
              <li key={r.id}>
                <Link href={`/reservations/${r.id}`} className="block space-y-1 rounded-xl border bg-card p-3.5">
                  <div className="flex items-start justify-between gap-2"><span className="min-w-0 font-semibold">{r.guest}</span><StatusBadge status={r.status} className="shrink-0" /></div>
                  <div className="text-sm text-muted-foreground">{r.rooms.length ? `Phòng ${r.rooms.map((x) => x.number).join(', ')}` : 'Chưa xếp phòng'}, {r.nights} đêm, {r.agent ?? codeLabel(r.channel)}</div>
                  <div className="text-sm tabular-nums text-muted-foreground">{dmy(r.checkIn)} đến {dmy(r.checkOut)}</div>
                  {r.optionUntil && <OptionHint until={r.optionUntil} reason={r.tentativeReason} />}
                  <div className="flex items-end justify-between gap-2 pt-1">
                    <span className="text-xs text-muted-foreground">{r.code}</span>
                    <span className="text-right"><span className="block font-semibold tabular-nums">{money(r.roomTotal)} ₫</span><Debt balance={r.balance} /></span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <div className="scroll-table hidden overflow-x-auto rounded-xl border bg-card md:block">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-left text-xs">
                <tr>
                  <th className="!bg-secondary px-3 py-3 font-semibold">Khách</th>
                  <th className="px-3 py-3 font-semibold">Trạng thái</th>
                  <th className="px-3 py-3 font-semibold">Phòng</th>
                  <th className="px-3 py-3 font-semibold">Ngày đến</th>
                  <th className="px-3 py-3 font-semibold">Ngày đi</th>
                  <th className="px-3 py-3 text-right font-semibold">Đêm</th>
                  <th className="px-3 py-3 font-semibold">Nguồn</th>
                  <th className="px-3 py-3 text-right font-semibold">Tiền phòng</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((r) => (
                  <tr key={r.id} className="border-t hover:bg-muted/50">
                    <td className="max-w-64 px-3 py-2.5"><Link className="block truncate font-semibold underline-offset-2 hover:underline" href={`/reservations/${r.id}`}>{r.guest}</Link><div className="truncate text-xs text-muted-foreground">{r.code}{r.agentRef && `, ${r.agentRef}`}</div></td>
                    <td className="px-3 py-2.5"><StatusBadge status={r.status} />{r.optionUntil && <OptionHint until={r.optionUntil} reason={r.tentativeReason} />}</td>
                    <td className="px-3 py-2.5"><span className="font-semibold tabular-nums">{r.rooms.map((x) => x.number).join(', ') || '–'}</span><div className="text-xs text-muted-foreground">{[...new Set(r.rooms.map((x) => x.type))].join(', ')}</div></td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{dmy(r.checkIn)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{dmy(r.checkOut)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.nights}</td>
                    <td className="max-w-40 px-3 py-2.5"><div className="truncate">{r.agent ?? codeLabel(r.channel)}</div>{r.segment && <div className="truncate text-xs text-muted-foreground">{codeLabel(r.segment)}</div>}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right"><span className="font-semibold tabular-nums">{money(r.roomTotal)} ₫</span><Debt balance={r.balance} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Tiền là giá gộp, đã gồm phí phục vụ 5% và VAT. Khách còn nợ thì số nợ hiện đỏ dưới tiền phòng.</p>
          {list.total > list.size && (
            <div className="flex justify-between text-sm">
              {page > 0 ? <Link className={ui.ghost} href={pageLink(page - 1)}>Trang trước</Link> : <span />}
              {(page + 1) * list.size < list.total && <Link className={ui.ghost} href={pageLink(page + 1)}>Trang sau</Link>}
            </div>
          )}
        </>
      )}
      <div className="sm:hidden [&>button]:w-full">{groupCard}</div>
    </div>
  );
}

/** Số còn nợ dưới tiền phòng: chỉ hiện khi khách còn nợ; khách trả dư thì ghi rõ */
function Debt({ balance }: { balance: string }) {
  if (balance === '0') return null;
  return balance.startsWith('-') ? <span className="block text-xs text-success">Trả trước {money(balance.slice(1))} ₫</span> : <span className="block text-xs font-medium text-destructive">Còn nợ {money(balance)} ₫</span>;
}

/** Chờ xác nhận: hạn giữ chỗ; quá hạn thì báo đỏ (không tự huỷ, lễ tân xác nhận hoặc huỷ) */
function OptionHint({ until, reason }: { until: string; reason?: string | null }) {
  const over = Date.parse(until) < Date.now();
  return <div className={over ? 'mt-0.5 text-xs font-medium text-destructive' : 'mt-0.5 text-xs text-muted-foreground'}>{over ? 'Quá hạn giữ' : 'Giữ đến'} {fmtDateTime(until)}{reason ? ` · ${reason}` : ''}</div>;
}
