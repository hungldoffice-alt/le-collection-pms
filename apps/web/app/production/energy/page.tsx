import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDateTime, type TariffWindow } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { DateInput } from '@/components/pms/date-input';
import { hasPermAt } from '@/lib/perm';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type Tou = {
  from: string; to: string; config: { peak: [number, number][]; offPeak: [number, number][]; peakDays: number[] };
  electricity: { window: TariffWindow; label: string; usage: string; amount: string; pct: number | null }[];
  runs: { window: TariffWindow; label: string; count: number }[];
  peakRuns: { id: string; batchNo: string; plant: string; product: string; startedAt: string; endedAt: string; peakMinutes: number; peakOverrideReason: string | null; peakAlertedAt: string | null }[];
};
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const DAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** Phase 103: điện theo khung giá (công tơ 3 giá) và mẻ giặt / đóng chai chạy giờ cao điểm */
export default async function EnergyPage(
  props0: { searchParams: Promise<{ p?: string; property?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'IV.PRODUCTION', p.id) || me.roles.some((r) => r.role === 'ACCOUNTANT' && (r.propertyId === null || r.propertyId === p.id)));
  if (!mine.length) return <EmptyState title="Chỉ xưởng, kho, kế toán và quản lý xem điện theo khung giờ" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const qs = new URLSearchParams({ ...(searchParams.from ? { from: searchParams.from } : {}), ...(searchParams.to ? { to: searchParams.to } : {}) });
  const t = await api<Tou>(`/properties/${pid}/energy-tou?${qs}`);
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Điện theo khung giờ" description={`Cao điểm ${t.config.peak.map(([a, b]) => `${hm(a)}-${hm(b)}`).join(', ')} (${t.config.peakDays.map((d) => DAY[d]).join(', ')}), thấp điểm ${t.config.offPeak.map(([a, b]) => `${hm(a)}-${hm(b)}`).join(', ')}, còn lại bình thường. Mẻ giặt, đóng chai chạy giờ cao điểm mà không có lý do khẩn sẽ báo trưởng xưởng.`} />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <DateInput aria-label="Từ ngày" name="from" defaultValue={t.from} className="w-32 rounded-md border border-border px-2 py-1" />
        <DateInput aria-label="Đến ngày" name="to" defaultValue={t.to} className="w-32 rounded-md border border-border px-2 py-1" />
      </FilterForm>
      <section className="space-y-2">
        <h2 className="font-medium">Điện tiêu thụ theo biểu giá (công tơ 3 giá)</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {t.electricity.map((e) => (
            <div key={e.window} className={cn('rounded-lg border border-border p-3', e.window === 'PEAK' && 'border-warning/50')}>
              <div className="text-xs text-muted-foreground">{e.label}</div>
              <div className="text-xl font-semibold tabular-nums">{Number(e.usage).toLocaleString('vi-VN')} kWh</div>
              <div className="text-xs text-muted-foreground">{e.pct !== null ? `${e.pct}% tổng` : 'chưa có chỉ số'}{e.amount !== '0' ? `, ${money(e.amount)}` : ''}</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Nhập chỉ số từng biểu ở trang Chi phí vận hành (chọn biểu giá khi ghi chỉ số công tơ điện).</p>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Mẻ sản xuất theo khung giờ</h2>
        <p className="text-sm">{t.runs.map((r) => `${r.label}: ${r.count} mẻ`).join(' · ')}</p>
        {t.peakRuns.length ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Mẻ</th><th className="px-3 py-2">Giờ chạy</th><th className="px-3 py-2 text-right">Phút cao điểm</th><th className="px-3 py-2">Lý do khẩn</th></tr></thead>
              <tbody>
                {t.peakRuns.map((b) => (
                  <tr key={b.id} className={cn('border-t border-border', !b.peakOverrideReason && 'bg-destructive/5')}>
                    <td className="px-3 py-2"><span className="font-mono text-xs">{b.batchNo}</span> {b.product}</td>
                    <td className="px-3 py-2 text-xs">{fmtDateTime(b.startedAt)} - {fmtDateTime(b.endedAt)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{b.peakMinutes}</td>
                    <td className="px-3 py-2 text-xs">{b.peakOverrideReason ?? 'Không có (đã báo trưởng xưởng)'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted-foreground">Không có mẻ nào chạy giờ cao điểm trong khoảng này.</p>}
      </section>
      <p className="text-xs text-muted-foreground">Theo dõi để dời mẻ giặt, đóng chai sang giờ thấp điểm. Giá từng biểu theo hoá đơn điện lực; hệ thống không tự tính tiền điện từ khung giờ.</p>
    </div>
  );
}
