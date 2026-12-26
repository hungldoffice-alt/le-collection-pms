import { AddSheet } from '@/components/pms/add-sheet';
import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import type { OverbookBoard, OverbookReport, Property, WalkPlan } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { EmptyState, Money, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import { LimitForm } from './limit-form';
import { WalkPlanForm } from './walk-plan';

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
import { dm, dmHeader } from '@/lib/format';
import { ui } from '@/lib/ui';

/** Bán vượt có kiểm soát: giới hạn theo hạng × đêm, đang chờ xếp phòng, các lần chuyển khách */
export default async function Overbook(props: { searchParams: Promise<{ property?: string; from?: string }> }) {
  const sp = await props.searchParams;
  const properties = (await api<Property[]>('/properties').catch(() => [] as Property[])).filter((p) => hasRooms(p.kind));
  const prop = properties.find((p) => p.id === sp.property) ?? properties[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  const pid = prop.id;
  const bd = prop.businessDate.slice(0, 10);
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : bd;
  const to = addDays(from, 14);
  const [board, rep, plan] = await Promise.all([
    api<OverbookBoard>(`/properties/${pid}/overbook?from=${from}&to=${to}`).catch(() => null),
    api<OverbookReport>(`/properties/${pid}/overbook/report?from=${addDays(bd, -30)}&to=${addDays(bd, 90)}`).catch(() => null),
    api<WalkPlan>(`/properties/${pid}/walk-plan`).catch(() => null),
  ]);
  const dates = board?.roomTypes[0]?.nights.map((n) => n.date) ?? [];
  return (
    <div className="space-y-4">
      <PageHeader title="Bán vượt" description="Nhận thêm đặt phòng theo hạng khi đã hết phòng, trong giới hạn quản lý đặt cho từng đêm. Phòng đã xếp số không bao giờ bị trùng." />
      <PropertyChips items={properties} active={pid} href={(id) => `/overbook?property=${id}`} />
      {!board ? (
        <Alert variant="destructive">Không tải được bảng bán vượt.</Alert>
      ) : (
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium">Giới hạn và đã dùng, {dm(from)} → {dm(addDays(to, -1))}</h2>
            <div className="flex gap-2 text-sm">
              <Link className={ui.link} href={`/overbook?property=${pid}&from=${addDays(from, -14)}`}>‹ 14 ngày trước</Link>
              <Link className={ui.link} href={`/overbook?property=${pid}&from=${addDays(from, 14)}`}>14 ngày sau ›</Link>
            </div>
          </div>
          <div className="scroll-table overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="p-1 text-left font-medium">Hạng phòng</th>
                  {dates.map((d) => <th key={d} className="p-1 font-normal">{dmHeader(d)}</th>)}
                </tr>
              </thead>
              <tbody>
                {board.roomTypes.map((t) => (
                  <tr key={t.id} className="border-t">
                    <th className="p-1 text-left font-medium">{t.name}<span className="block text-2xs font-normal text-muted-foreground">{t.rooms} phòng · trần {t.cap}</span></th>
                    {t.nights.map((n) => (
                      <td key={n.date} title={`Giới hạn ${n.limit}, đã bán vượt ${n.used}, còn ${n.left}${n.cushion != null ? `; dự kiến khách không đến ${n.expectedNoShow ?? 0} phòng → tối đa ${n.cushion}` : ''}`} className={cn('p-1 text-center', n.used > 0 && 'bg-warning/15 font-medium text-warning', n.limit === 0 && 'text-muted-foreground')}>
                        {n.limit ? `${n.used}/${n.effectiveLimit ?? n.limit}` : '·'}
                        {n.cushion != null && n.cushion > 0 && <span className="block text-2xs text-muted-foreground">≤{n.cushion}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Ô ghi đã bán vượt / giới hạn đang áp. Dấu chấm: chưa mở bán vượt (giới hạn 0). Trần mỗi hạng là 10% số phòng, tối thiểu 1.{board.noShowCap ? <> Giới hạn không vượt số phòng dự kiến khách không đến (dòng ≤ dưới ô, xem <Link className="underline" href={`/no-show-risk?property=${pid}`}>rủi ro không đến</Link>); phải có kế hoạch chuyển khách mới mở bán vượt.</> : null}</p>
          <AddSheet label="Đặt giới hạn bán vượt"><LimitForm propertyId={pid} from={from} roomTypes={board.roomTypes.map((t) => ({ id: t.id, name: t.name, cap: t.cap }))} /></AddSheet>
        </section>
      )}
      {plan && (
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Kế hoạch chuyển khách</h2>
          <p className="text-xs text-muted-foreground">Hết phòng thật thì chuyển khách sang cơ sở chị em cùng cụm theo thứ tự này; bỏ qua cơ sở xếp trên còn phòng phải ghi lý do.</p>
          <WalkPlanForm propertyId={pid} plan={plan} />
        </section>
      )}
      {rep && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="space-y-2 rounded-xl border bg-card p-4">
            <h2 className="font-medium">Chờ xếp phòng ({rep.pending.length})</h2>
            {rep.pending.length === 0 ? <p className={ui.empty}>Không có đặt phòng bán vượt nào đang chờ.</p> : (
              <ul className="divide-y text-sm">
                {rep.pending.map((r) => <li key={r.id} className="flex items-center justify-between gap-2 py-1.5"><Link className={`${ui.rowLink} -my-1.5`} href={`/reservations/${r.id}`}>{r.code}</Link><span className="text-muted-foreground">{r.roomType} · {r.rooms} phòng · {dm(r.checkIn)} → {dm(r.checkOut)}</span></li>)}
              </ul>
            )}
          </section>
          <section className="space-y-2 rounded-xl border bg-card p-4">
            <h2 className="font-medium">Đã chuyển khách · đền bù <Money value={rep.totalCompensation} /></h2>
            {rep.walks.length === 0 ? <p className={ui.empty}>Chưa phải chuyển khách nào trong 30 ngày qua và 90 ngày tới.</p> : (
              <ul className="divide-y text-sm">
                {rep.walks.map((r) => <li key={r.id} className="space-y-0.5 py-1.5"><div className="flex items-center justify-between gap-2"><Link className={`${ui.rowLink} -my-1.5`} href={`/reservations/${r.id}`}>{r.code}</Link><Money value={r.compensation} /></div><div className="text-xs text-muted-foreground">{dm(r.checkIn)} · sang {r.walkedTo} · {r.by}</div></li>)}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
