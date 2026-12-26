import { FilterForm } from '@/components/pms/filter-form';
import Link from 'next/link';
import { fmtDate } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { DateInput } from '@/components/pms/date-input';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import { Alert } from '@/components/ui/alert';

type Level = 'chain' | 'entity' | 'property' | 'center' | 'channel';
type Row = { key: string; label: string; revenue: string; internalRevenue: string; eliminated: string; total: string; sharePct: number | null; roomNights: number; adr: string | null; drill: ({ level: Level; from: string; to: string; entityId?: string; propertyId?: string; center?: string }) | null };
type Drill = { level: Level; levelLabel: string; from: string; to: string; breadcrumbs: { level: Level; label: string }[]; totals: { total: string; internalEliminated: string; roomNights: number }; rows: Row[]; readOnly: boolean; statementTimeoutMs: number; elapsedMs: number; note: string };

const LEVELS: { level: Level; label: string }[] = [
  { level: 'chain', label: 'Toàn chuỗi' },
  { level: 'entity', label: 'Pháp nhân' },
  { level: 'property', label: 'Cơ sở' },
  { level: 'center', label: 'Trung tâm lợi nhuận' },
  { level: 'channel', label: 'Kênh bán' },
];
const NEXT: Record<Level, Level | null> = { chain: 'entity', entity: 'property', property: 'center', center: 'channel', channel: null };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const SAFE = /^[A-Za-z0-9_-]{1,60}$/;

/**
 * Phase 128: bảng điều hành nhiều chiều. Bấm từng dòng để đi xuống: toàn chuỗi → pháp nhân → cơ sở → trung tâm lợi nhuận → kênh bán.
 * Máy chủ đọc trong giao dịch chỉ đọc có giới hạn thời gian; chỉ số tổng hợp, không có dữ liệu khách.
 */
export default async function ExplorerPage(
  props0: { searchParams: Promise<{ level?: string; from?: string; to?: string; entityId?: string; propertyId?: string; center?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  if (!props.some((p) => hasPermAt(me, 'BI.EXPLORE', p.id))) return <EmptyState title="Cần quyền xem bảng điều hành nhiều chiều (quản lý, kế toán)" />;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const from = searchParams.from && ISO.test(searchParams.from) ? searchParams.from : `${today.slice(0, 8)}01`;
  const to = searchParams.to && ISO.test(searchParams.to) ? searchParams.to : today;
  const level = (LEVELS.find((l) => l.level === searchParams.level)?.level ?? 'property') as Level;
  const filters = Object.fromEntries((['entityId', 'propertyId', 'center'] as const).flatMap((k) => (searchParams[k] && SAFE.test(searchParams[k]!) ? [[k, searchParams[k]!]] : []))) as Record<string, string>;
  const qs = (x: Record<string, string | undefined>) => new URLSearchParams(Object.entries(x).filter((e): e is [string, string] => !!e[1])).toString();
  const q = qs({ level, from, to, ...filters });
  let d: Drill;
  try {
    d = await api<Drill>(`/bi/explorer?${q}`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được số liệu.'}</Alert>;
  }
  // bấm một mục trên đường dẫn: xem cấp ngay dưới mục đó, giữ các bộ lọc phía trên
  const keep: Record<Level, string[]> = { chain: [], entity: ['entityId'], property: ['entityId', 'propertyId'], center: ['entityId', 'propertyId', 'center'], channel: ['entityId', 'propertyId', 'center'] };
  const crumbHref = (lv: Level) => `/executive/explorer?${qs({ level: NEXT[lv] ?? lv, from, to, ...Object.fromEntries(keep[lv].map((k) => [k, filters[k]])) })}`;
  const max = d.rows.reduce((m, r) => (BigInt(r.total) > m ? BigInt(r.total) : m), 0n);

  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Phân tích nhiều chiều" description="Doanh thu thuần theo toàn chuỗi, pháp nhân, cơ sở, trung tâm lợi nhuận và kênh bán. Bấm một dòng để xem chi tiết bên dưới. Doanh thu nội bộ (nước, giặt cho cơ sở khác) được loại khi cộng lên pháp nhân và toàn chuỗi." />
      <FilterForm className="grid gap-2 text-sm sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <input type="hidden" name="level" value={level} />
        {Object.entries(filters).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <DateInput name="from" aria-label="Từ ngày" defaultValue={from} className={ui.input} />
        <DateInput name="to" aria-label="Đến ngày" defaultValue={to} className={ui.input} />
        <span />
      </FilterForm>

      <nav aria-label="Đường dẫn" className="flex flex-wrap items-center gap-1 text-sm">
        {d.breadcrumbs.map((b, i) => (
          <span key={b.level} className="flex items-center gap-1">
            {i > 0 && <span className="text-muted-foreground">›</span>}
            <Link className="lc-row-link rounded-md px-1 underline-offset-2 hover:underline" href={crumbHref(b.level)}>{b.label}</Link>
          </span>
        ))}
        <span className="text-muted-foreground">› theo {d.levelLabel.toLowerCase()}</span>
      </nav>
      <div className="flex flex-wrap gap-1 text-sm">
        {LEVELS.map((l) => (
          <Link key={l.level} className={cn('rounded-full border px-3 py-1', l.level === level ? 'border-brand bg-brand text-brand-fg' : 'border-border')} href={`/executive/explorer?${qs({ level: l.level, from, to, ...filters })}`}>{l.label}</Link>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span>{fmtDate(from)} – {fmtDate(to)} · cộng <b>{vnd(d.totals.total)} ₫</b>{d.totals.internalEliminated !== '0' ? ` · đã loại nội bộ ${vnd(d.totals.internalEliminated)} ₫` : ''}{d.totals.roomNights ? ` · ${d.totals.roomNights.toLocaleString('vi-VN')} đêm phòng` : ''}</span>
        <ExportButtons href={`/executive/explorer/export?${q}`} csv />
      </div>

      {d.rows.length === 0 ? <EmptyState title="Không có doanh thu trong khoảng này" /> : (
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr><th className="py-1">{d.levelLabel}</th><th className="text-right">Doanh thu thuần</th><th className="text-right">Nội bộ</th><th className="text-right">Cộng</th><th className="w-40">Tỷ trọng</th><th className="text-right">Đêm phòng</th><th className="text-right">Giá phòng TB</th></tr>
          </thead>
          <tbody>
            {d.rows.map((r) => (
              <tr key={r.key} className="border-t border-border">
                <td className="py-1.5">{r.drill ? <Link className="font-medium underline-offset-2 hover:underline" href={`/executive/explorer?${qs({ ...r.drill })}`}>{r.label}</Link> : r.label}</td>
                <td className="text-right tabular-nums">{vnd(r.revenue)}</td>
                <td className="text-right tabular-nums text-muted-foreground">{r.internalRevenue === '0' ? '' : `${vnd(r.internalRevenue)}${r.eliminated !== '0' ? ' (loại)' : ''}`}</td>
                <td className="text-right font-medium tabular-nums">{vnd(r.total)}</td>
                <td>
                  <span className="flex items-center gap-2">
                    <span className="h-2 flex-1 rounded-full bg-muted"><span className="block h-2 rounded-full bg-brand" style={{ width: `${max > 0n ? Number((BigInt(r.total) * 100n) / max) : 0}%` }} /></span>
                    <span className="w-12 text-right tabular-nums text-xs">{r.sharePct === null ? '' : `${r.sharePct.toLocaleString('vi-VN')}%`}</span>
                  </span>
                </td>
                <td className="text-right tabular-nums">{r.roomNights ? r.roomNights.toLocaleString('vi-VN') : ''}</td>
                <td className="text-right tabular-nums">{r.adr ? vnd(r.adr) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <p className="text-xs text-muted-foreground">{d.note} Đọc trong giao dịch chỉ đọc, tối đa {(d.statementTimeoutMs / 1000).toLocaleString('vi-VN')} giây mỗi lần ({d.elapsedMs.toLocaleString('vi-VN')} ms lần này).</p>
    </div>
  );
}
