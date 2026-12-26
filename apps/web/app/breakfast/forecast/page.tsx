import Link from 'next/link';
import { fmtDate, fmtDateTime, hasRooms, MEAL_PLAN_LABEL } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { ForecastLive } from './live';
import { ui } from '@/lib/ui';

type Covers = { rooms: number; adults: number; children: number };
type Breakdown = Covers & { inHouse: Covers; arrivals: Covers; byMealPlan: Record<string, Covers>; byNationality: (Covers & { code: string | null; label: string })[] };
type Forecast = {
  propertyId: string; serviceDate: string;
  snapshot: (Breakdown & { id: string; revision: number; generatedBy: string; generatedAt: string }) | null;
  live: Breakdown;
  changedSinceSnapshot: number | null;
  actual: { served: number; entitledServed: number; extra: number; accuracyPct: number | null };
};
type HistoryRow = { serviceDate: string; rooms: number; adults: number; children: number; covers: number; revision: number; generatedAt: string; served: number; extra: number; accuracyPct: number | null };

const addDays = (s: string, n: number) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const covers = (c: Covers) => c.adults + c.children;

/**
 * Phase 126: dự báo số khách ăn sáng ngày mai gửi bếp lúc 18:00 (khách đang ở + khách đến chưa nhận phòng, theo mã giá có ăn sáng):
 * người lớn, trẻ em, theo gói ăn và quốc tịch để bếp chuẩn bị món. Sáng hôm sau so với số đã soát thực tế.
 */
export default async function BreakfastForecastPage(props0: { searchParams: Promise<{ property?: string; date?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  const bd = prop.businessDate.slice(0, 10);
  const date = searchParams.date && ISO.test(searchParams.date) ? searchParams.date : addDays(bd, 1);
  const [f, history] = await Promise.all([
    api<Forecast>(`/properties/${prop.id}/breakfast/forecast?date=${date}`),
    api<HistoryRow[]>(`/properties/${prop.id}/breakfast/forecast-history?from=${addDays(bd, -13)}&to=${addDays(bd, 14)}`).catch(() => [] as HistoryRow[]),
  ]);
  const shown = f.snapshot ?? f.live;
  const future = date > bd;
  const canRun = future && date <= addDays(bd, 14);
  const href = (d: string) => `/breakfast/forecast?property=${prop.id}&date=${d}`;

  return (
    <div className="max-w-5xl space-y-5">
      <PageHeader title="Dự báo ăn sáng" meta={`${prop.name} · sáng ${fmtDate(date)}`} description="Máy tự lập lúc 18:00 cho sáng hôm sau và gửi bếp. Tính khách đang ở và khách sắp đến có mã giá kèm ăn sáng; khách chỉ thuê phòng không tính." />
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/breakfast/forecast?property=${id}`} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link className="rounded-md border border-border px-3 py-1.5" href={href(addDays(date, -1))}>‹</Link>
        <span className="min-w-28 text-center font-medium">{fmtDate(date)}</span>
        <Link className="rounded-md border border-border px-3 py-1.5" href={href(addDays(date, 1))}>›</Link>
        <Link className={cn('rounded-md border px-3 py-1.5', date === addDays(bd, 1) ? 'border-brand bg-brand text-brand-fg' : 'border-border')} href={href(addDays(bd, 1))}>Sáng mai</Link>
        <span className="ml-auto"><ForecastLive propertyId={prop.id} serviceDate={date} canRun={canRun} /></span>
      </div>

      <section className="grid gap-3 sm:grid-cols-4">
        <Stat label="Suất ăn dự báo" value={covers(shown)} sub={`${shown.adults} người lớn · ${shown.children} trẻ em`} strong />
        <Stat label="Số phòng" value={shown.rooms} />
        <Stat label="Khách đang ở" value={covers(shown.inHouse)} sub={`${shown.inHouse.rooms} phòng`} />
        <Stat label="Khách đến chưa nhận phòng" value={covers(shown.arrivals)} sub={`${shown.arrivals.rooms} phòng`} />
      </section>
      <p className="text-sm text-muted-foreground">
        {f.snapshot ? <>Bản gửi bếp lần {f.snapshot.revision} lúc {fmtDateTime(f.snapshot.generatedAt)} ({f.snapshot.generatedBy === 'system' ? 'tự động' : f.snapshot.generatedBy}).</> : <>Chưa gửi bếp: số trên là số tính lúc này.</>}
        {f.changedSinceSnapshot ? <span className="ml-1 font-medium text-warning">Từ lúc gửi đã {f.changedSinceSnapshot > 0 ? 'tăng' : 'giảm'} {Math.abs(f.changedSinceSnapshot)} suất (đặt mới, huỷ, đổi ngày).</span> : null}
      </p>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-2">
          <h2 className="font-semibold">Theo gói ăn</h2>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Gói</th><th className="text-right">Phòng</th><th className="text-right">Người lớn</th><th className="text-right">Trẻ em</th></tr></thead>
            <tbody>
              {Object.entries(shown.byMealPlan).map(([k, c]) => (
                <tr key={k} className="border-t border-border"><td className="py-1">{MEAL_PLAN_LABEL[k] ?? k}</td><td className="text-right tabular-nums">{c.rooms}</td><td className="text-right tabular-nums">{c.adults}</td><td className="text-right tabular-nums">{c.children}</td></tr>
              ))}
            </tbody>
          </table></div>
        </section>
        <section className="space-y-2">
          <h2 className="font-semibold">Theo quốc tịch</h2>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Quốc tịch</th><th className="text-right">Phòng</th><th className="text-right">Người lớn</th><th className="text-right">Trẻ em</th></tr></thead>
            <tbody>
              {shown.byNationality.map((n) => (
                <tr key={n.code ?? 'none'} className="border-t border-border"><td className="py-1">{n.label}</td><td className="text-right tabular-nums">{n.rooms}</td><td className="text-right tabular-nums">{n.adults}</td><td className="text-right tabular-nums">{n.children}</td></tr>
              ))}
            </tbody>
          </table></div>
          <p className="text-xs text-muted-foreground">Quốc tịch lấy theo khách đứng tên đặt phòng.</p>
        </section>
      </div>

      {!future && (
        <section className="rounded-lg border border-border p-4 text-sm">
          Đã soát thực tế: <b>{f.actual.served}</b> suất ({f.actual.extra} suất thêm tính tiền).
          {f.actual.accuracyPct !== null && <> Khách trong tiêu chuẩn ăn bằng <b>{f.actual.accuracyPct.toLocaleString('vi-VN')}%</b> số dự báo.</>}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Dự báo so với thực tế</h2>
        {history.length === 0 ? <p className={ui.empty}>Chưa có dự báo nào đã gửi.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Sáng</th><th className="text-right">Dự báo</th><th className="text-right">Đã soát</th><th className="text-right">Suất thêm</th><th className="text-right">Tỷ lệ</th><th>Gửi lần</th></tr></thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.serviceDate} className="border-t border-border">
                  <td className="py-1 tabular-nums"><Link className="underline" href={href(h.serviceDate)}>{fmtDate(h.serviceDate)}</Link></td>
                  <td className="text-right tabular-nums">{h.covers}</td>
                  <td className="text-right tabular-nums">{h.serviceDate > bd ? '' : h.served}</td>
                  <td className="text-right tabular-nums">{h.serviceDate > bd ? '' : h.extra}</td>
                  <td className="text-right tabular-nums">{h.accuracyPct === null ? '' : `${h.accuracyPct.toLocaleString('vi-VN')}%`}</td>
                  <td className="tabular-nums">{h.revision}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, sub, strong }: { label: string; value: number; sub?: string; strong?: boolean }) {
  return (
    <div className={cn('rounded-lg border border-border p-4', strong && 'border-brand/40 bg-brand/5')}>
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="font-display text-3xl font-semibold tabular-nums">{value.toLocaleString('vi-VN')}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
