import { unstable_rethrow } from 'next/navigation';
import { codeLabel, hasRooms } from '@lc/shared';
import Link from 'next/link';
import { CalendarRange } from 'lucide-react';
import { OccupancyBars, OccupancyRing, RankBars } from '@/components/pms/charts';
import { PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips, propertyStyle } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { type Dashboard, type Property } from '@/lib/api';
import { dmy, money, vndShort } from '@/lib/format';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';

const RANGES = [14, 30, 60, 90];

/** Tổng quan một cơ sở: tối nay, N ngày tới theo ngày, hạng phòng, nguồn khách. Số tiền là giá gộp (đã gồm phí 5% và VAT). */
export default async function DashboardPage(props: { searchParams: Promise<{ property?: string; days?: string }> }) {
  const searchParams = await props.searchParams;
  const properties = (await api<Property[]>('/properties').catch(() => [] as Property[])).filter((p) => hasRooms(p.kind));
  const pid = properties.find((p) => p.id === searchParams.property)?.id ?? properties[0]?.id ?? 'LE_BOUTIQUE';
  const days = RANGES.includes(Number(searchParams.days)) ? Number(searchParams.days) : 30;
  const s = propertyStyle(pid);
  let d: Dashboard | null = null;
  let err = '';
  try {
    d = await api<Dashboard>(`/properties/${pid}/dashboard?days=${days}`);
  } catch (e) {
    unstable_rethrow(e);
    err = (e as Error).message;
  }
  const href = (q: { property?: string; days?: number }) => `/dashboard?property=${q.property ?? pid}&days=${q.days ?? days}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Báo cáo tổng quan"
        description={d ? `${d.name} · ngày kinh doanh ${dmy(d.businessDate)} · ${d.rooms} phòng đang bán` : 'Công suất, doanh thu phòng và nguồn khách'}
        actionsFrom="sm"
        actions={<Link href={`/tape-chart?property=${pid}`} className={buttonVariants({ variant: 'outline' })}><CalendarRange className="size-4" />Lịch phòng</Link>}
      />
      <PropertyChips items={properties} active={pid} href={(id) => href({ property: id })} />
      {err && <Alert variant="destructive" title="Không tải được số liệu">{err}</Alert>}
      {d && (
        <>
          <section aria-label="Tối nay" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="col-span-2 flex items-center gap-4 p-4 lg:col-span-1">
              <OccupancyRing value={d.today.occupancy} stroke={s.stroke} label="Công suất tối nay" />
              <div>
                <div className="text-xs text-muted-foreground">Công suất tối nay</div>
                <div className="text-xl font-semibold tabular-nums">{d.today.occupied}/{d.today.available} phòng</div>
                <div className="text-xs text-muted-foreground">{d.today.guests} khách lưu trú</div>
              </div>
            </Card>
            <Stat label="Khách đến hôm nay" value={d.today.arrivals} sub={`Đã nhận phòng ${d.today.arrivalsDone}/${d.today.arrivals}`} />
            <Stat label="Khách đi hôm nay" value={d.today.departures} sub={`Đã trả phòng ${d.today.departuresDone}/${d.today.departures}`} />
            <Stat className="col-span-2 lg:col-span-1" label="ADR · RevPAR tối nay" value={vndShort(d.today.adr)} sub={`RevPAR ${vndShort(d.today.revpar)} · doanh thu phòng ${vndShort(d.today.revenue)}`} />
          </section>

          <section aria-label="Hoạt động hôm nay" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Link href={`/reservations?property=${pid}&view=all&dateField=created&from=${d.businessDate}&to=${d.businessDate}`} className="rounded-xl transition-shadow hover:shadow-sm">
              <Stat label="Đặt mới hôm nay" value={d.activity.newBookings} sub={d.activity.newBookings ? `${d.activity.newRoomNights} đêm phòng · ${vndShort(d.activity.newValue)}` : 'Chưa có đặt phòng mới'} tone={d.activity.newBookings ? 'up' : undefined} />
            </Link>
            <Link href={`/reservations?property=${pid}&view=cancelled`} className="rounded-xl transition-shadow hover:shadow-sm">
              <Stat label="Huỷ, không đến hôm nay" value={d.activity.cancellations + d.activity.noShows} sub={d.activity.cancellations + d.activity.noShows ? `${d.activity.cancellations} huỷ · ${d.activity.noShows} không đến · mất ${vndShort(d.activity.lostValue)}` : 'Không có'} tone={d.activity.cancellations + d.activity.noShows ? 'down' : undefined} />
            </Link>
            <Link href={`/reservations?property=${pid}&view=waitlist`} className="rounded-xl transition-shadow hover:shadow-sm">
              <Stat label="Danh sách chờ" value={d.activity.waitlist} sub={d.activity.waitlist ? 'Đặt phòng chờ có phòng trống' : 'Không có khách chờ'} />
            </Link>
            <Link href={`/tape-chart?property=${pid}`} className="rounded-xl transition-shadow hover:shadow-sm">
              <Stat label={`Ngày kín phòng (${d.days} ngày tới)`} value={d.activity.fullDays} sub={d.activity.firstFullDay ? `Gần nhất ${dmy(d.activity.firstFullDay)}: ngừng nhận thêm, cân nhắc tăng giá` : 'Chưa có ngày nào kín'} />
            </Link>
          </section>

          <Card>
            <CardHeader className="sm:flex-row sm:items-end sm:justify-between">
              <div>
                <CardTitle>Công suất phòng {d.days} ngày tới</CardTitle>
                <CardDescription>
                  Từ {dmy(d.period.from)}: trung bình <b className="text-foreground">{d.period.occupancy}%</b>, {d.period.roomNights} đêm phòng, doanh thu phòng {vndShort(d.period.revenue)}, ADR {vndShort(d.period.adr)}
                </CardDescription>
              </div>
              <nav aria-label="Khoảng ngày" className="flex gap-1 overflow-x-auto">
                {RANGES.map((n) => (
                  <Link key={n} href={href({ days: n })} aria-current={n === days ? 'page' : undefined} className={cn('inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-sm', n === days ? cn(s.solid, 'border-transparent') : 'bg-card hover:bg-muted')}>
                    {n} ngày
                  </Link>
                ))}
              </nav>
            </CardHeader>
            <CardContent>
              <OccupancyBars
                fill={s.dot}
                today={d.businessDate}
                data={d.forecast.map((f) => ({ date: f.date, value: f.occupancy, label: `${f.occupancy}% · ${f.occupied}/${f.available} phòng`, detail: `Doanh thu ${money(f.revenue)} · ADR ${vndShort(f.adr)}` }))}
              />
              <p className="mt-2 text-xs text-muted-foreground">Di chuột hoặc chạm vào cột để xem số phòng và doanh thu từng ngày. Giá đã gồm phí phục vụ 5% và VAT.</p>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Nguồn khách</CardTitle>
                <CardDescription>Đêm phòng {d.days} ngày tới theo nguồn đặt</CardDescription>
              </CardHeader>
              <CardContent>
                {d.sources.length ? (
                  <RankBars fill={s.dot} rows={d.sources.slice(0, 8).map((x) => ({ key: x.source, label: codeLabel(x.source).replace(/^(CÔNG TY|CTY)\s+(TNHH|CỔ PHẦN|CP)(\s+MTV)?\s+/i, ''), value: x.roomNights, display: `${x.roomNights} đêm · ${x.share}%`, sub: vndShort(x.revenue) }))} />
                ) : (
                  <p className={ui.empty}>Chưa có đặt phòng trong khoảng này.</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Hạng phòng</CardTitle>
                <CardDescription>Công suất {d.days} ngày tới theo hạng phòng</CardDescription>
              </CardHeader>
              <CardContent>
                <RankBars fill={s.dot} rows={d.roomTypes.map((t) => ({ key: t.code, label: `${t.name} (${t.rooms} phòng)`, value: t.occupancy, display: `${t.occupancy}%`, sub: `${t.roomNights} đêm · ${vndShort(t.revenue)}` }))} />
              </CardContent>
            </Card>
          </div>

          <details className="rounded-xl border bg-card">
            <summary className="cursor-pointer p-4 text-sm font-medium">Bảng số liệu theo ngày</summary>
            <div className="scroll-table overflow-x-auto border-t">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-xs text-muted-foreground">
                  <tr><th className="p-2 text-left font-medium">Ngày</th><th className="p-2 text-right font-medium">Phòng có khách</th><th className="p-2 text-right font-medium">Công suất</th><th className="p-2 text-right font-medium">ADR</th><th className="p-2 text-right font-medium">Doanh thu phòng</th></tr>
                </thead>
                <tbody>
                  {d.forecast.map((f) => (
                    <tr key={f.date} className="border-t">
                      <td className="p-2 tabular-nums">{dmy(f.date)}</td>
                      <td className="p-2 text-right tabular-nums">{f.occupied}/{f.available}</td>
                      <td className="p-2 text-right tabular-nums">{f.occupancy}%</td>
                      <td className="p-2 text-right tabular-nums">{money(f.adr)}</td>
                      <td className="p-2 text-right tabular-nums">{money(f.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
