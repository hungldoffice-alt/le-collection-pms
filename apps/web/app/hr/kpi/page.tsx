import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDateTime, KPI_DEPT_LABEL, type KpiMetric } from '@lc/shared';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import { PropertyChips } from '@/components/pms/property';
import type { Me, Property } from '@/lib/api';
import { money } from '@/lib/format';
import { hasPermAt } from '@/lib/perm';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { FreezeButton, VoidButton } from './kpi-client';

type Row = { username: string; fullName: string | null; employeeCode: string | null; department: 'FO' | 'HK' | 'OPS' | 'GM'; departmentLabel: string; metrics: KpiMetric[]; score: number; frozen: { id: string; score: number; frozenAt: string; frozenBy: string } | null };
type Kpi = { month: string; rows: Row[] };
const fmtVal = (m: KpiMetric) => (m.value === null ? 'Chưa có số liệu' : m.unit === 'VND' ? money(m.value) : m.unit === '%' ? `${m.value}%` : `${m.value} ${m.unit}`);
const fmtTarget = (m: KpiMetric) => (m.unit === 'VND' ? money(m.target) : m.unit === '%' ? `${m.target}%` : `${m.target} ${m.unit}`);

/** Phase 92: bảng KPI tháng theo bộ phận, tính từ số liệu thật; chốt để tính thưởng */
export default async function KpiPage(props0: { searchParams: Promise<{ property?: string; month?: string }> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const mine = props.filter((p) => hasPermAt(me, 'HR.KPI', p.id));
  if (!mine.length) return <EmptyState title="Bảng KPI dành cho quản lý và nhân sự" />;
  const pid = mine.find((p) => p.id === sp.property)?.id ?? mine[0].id;
  const nowMonth = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : nowMonth;
  const [y, m] = month.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const label = (ym: string) => `${ym.slice(5)}/${ym.slice(0, 4)}`;
  const k = await api<Kpi>(`/properties/${pid}/kpi?month=${month}`);
  const isManager = me.roles.some((r) => (r.role === 'MANAGER' || r.role === 'ADMIN') && (r.propertyId === null || r.propertyId === pid));
  const unfrozen = k.rows.filter((r) => !r.frozen).length;
  const href = (o: Record<string, string>) => `/hr/kpi?${new URLSearchParams({ property: pid, month, ...o })}`;
  return (
    <div className="max-w-6xl space-y-5">
      <Link href="/hr" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Nhân sự</Link>
      <PageHeader title="KPI tháng" description="Tính từ số liệu đã ghi trong hệ thống, không chấm tay. Lễ tân: doanh thu nâng hạng do mình chào, ca thu ngân khớp tiền, điểm khách đánh giá với khách mình làm thủ tục nhận phòng. Buồng phòng: số phòng dọn xong, dọn phòng khách vừa trả trong thời gian chuẩn, tỉ lệ phòng được giám sát kiểm đạt. Xưởng / vận hành: giao nhận đồ vải và kiểm lô đúng hạn, tỉ lệ lô đạt hiệu suất và phiếu không thiếu. Chỉ tiêu không có số liệu thì không tính điểm." />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/hr/kpi?property=${id}&month=${month}`} />}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link className="rounded-md border border-border px-3 py-1" href={href({ month: prev })}>Tháng {label(prev)}</Link>
        <span className="font-medium">Tháng {label(month)}</span>
        {month < nowMonth && <Link className="rounded-md border border-border px-3 py-1" href={href({ month: next })}>Tháng {label(next)}</Link>}
        <span className="grow" />
        {month < nowMonth ? <FreezeButton pid={pid} month={month} label={label(month)} count={unfrozen} /> : <span className="text-xs text-muted-foreground">Tháng đang chạy: số liệu tạm tính, chốt sau khi hết tháng</span>}
        <ExportButtons href={`/hr/kpi/export?p=${pid}&month=${month}`} csv />
      </div>
      {k.rows.length === 0 ? <EmptyState title="Tháng này chưa có số liệu KPI" description="Số liệu lấy từ nâng hạng phòng, ca thu ngân, khảo sát khách, đổi trạng thái buồng phòng, phiếu đồ vải và lô sản xuất." /> : (
        (['GM', 'FO', 'HK', 'OPS'] as const).filter((d) => k.rows.some((r) => r.department === d)).map((d) => (
          <section key={d} className="space-y-2">
            <h2 className="font-medium">{KPI_DEPT_LABEL[d]}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 pr-3 font-normal">Nhân viên</th>{k.rows.find((r) => r.department === d)!.metrics.map((m) => <th key={m.key} className="max-lg:min-w-[9rem] py-1 pr-3 font-normal">{m.label.replace(/\s*\(.*\)$/, '')}<span className="block">Mục tiêu {fmtTarget(m)}, trọng số {m.weight}</span></th>)}<th className="py-1 pr-3 text-right font-normal">Điểm</th><th className="py-1 font-normal">Chốt</th></tr></thead>
                <tbody>
                  {k.rows.filter((r) => r.department === d).map((r) => (
                    <tr key={r.username} className="border-t align-top">
                      <td className="py-1.5 pr-3">{r.fullName ?? r.username}<span className="block text-xs text-muted-foreground">{r.employeeCode ?? r.username}</span></td>
                      {r.metrics.map((m) => <td key={m.key} className="py-1.5 pr-3 tabular-nums">{fmtVal(m)}{m.score !== undefined && <span className="block text-xs text-muted-foreground">{m.label.match(/\((.*)\)$/)?.[1] ?? ''} {m.score} điểm</span>}</td>)}
                      <td className={cn('py-1.5 pr-3 text-right text-base font-semibold tabular-nums', r.score >= 90 ? 'text-success' : r.score < 60 ? 'text-destructive' : '')}>{r.score}</td>
                      <td className="py-1.5 text-xs">{r.frozen ? <span>Đã chốt {r.frozen.score} điểm<span className="block text-muted-foreground">{r.frozen.frozenBy} {fmtDateTime(r.frozen.frozenAt)}</span>{isManager && <VoidButton id={r.frozen.id} />}</span> : <span className="text-muted-foreground">Chưa chốt</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
    </div>
  );
}
