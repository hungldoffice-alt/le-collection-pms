import { FilterForm } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { META_CHANNEL_LABEL, META_CHANNELS, META_COST_MODEL_LABEL, type MetaChannel, type MetaCostModel } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { DateInput } from '@/components/pms/date-input';
import { hasPermAt } from '@/lib/perm';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { CostEntry, SettingForm } from './meta-client';

type Setting = { propertyId: string; channel: MetaChannel; costModel: MetaCostModel; commissionBp: number };
type Row = { propertyId: string; property: string; channel: MetaChannel; label: string; costModel: MetaCostModel; clicks: number; impressions: number | null; bookings: number; roomNights: number; revenue: string; cost: string; costRatioPct: number | null; cpa: string | null; conversionPct: number | null };
type Report = { rows: Row[]; total: { cost: string; revenue: string; bookings: number; costRatioPct: number | null }; benchmark: { otaCommissionPct: number | null; otaGross: string; otaCommission: string; directGross: string; directBookings: number } };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Phase 110: Google Hotel Ads, Tripadvisor: đặt phòng theo UTM, chi phí bấm / hoa hồng, so với hoa hồng OTA */
export default async function MetaSearchPage(props0: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const searchParams = await props0.searchParams;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const from = ISO.test(searchParams.from ?? '') ? searchParams.from! : `${today.slice(0, 7)}-01`;
  const to = ISO.test(searchParams.to ?? '') ? searchParams.to! : today;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SM.META', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, kinh doanh xem meta-search" />;
  const [settings, rep] = await Promise.all([api<Setting[]>('/marketing/meta-search/settings'), api<Report>(`/marketing/meta-search/report?from=${from}&to=${to}`)]);
  const b = rep.benchmark;
  return (
    <div className="max-w-6xl space-y-6">
      <Link href="/marketing" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0"><ChevronLeft className="size-4" /> Tiếp thị</Link>
      <PageHeader
        title="Quảng cáo meta-search"
        description="Đặt phòng được tính cho meta-search khi đường dẫn vào trang đặt phòng mang thẻ UTM của kênh (utm_source=google, utm_medium=cpc, chiến dịch có chữ hotel; hoặc utm_source=tripadvisor). Chi phí: tiền bấm nhập từ báo cáo của kênh (CPC), hoặc hoa hồng tính trên doanh thu phòng khi khách ở. Cột cuối so với hoa hồng OTA cùng kỳ."
      />
      <FilterForm className="flex flex-wrap items-end gap-2 text-sm">
        <label className="block text-xs">Khách đến từ<DateInput name="from" defaultValue={from} className={cn(ui.input, 'w-32')} /></label>
        <label className="block text-xs">đến<DateInput name="to" defaultValue={to} className={cn(ui.input, 'w-32')} /></label>
      </FilterForm>
      <section className="space-y-2">
        <h2 className="font-medium">Hiệu quả theo kênh</h2>
        {rep.rows.length === 0 ? <p className={ui.empty}>Chưa có đặt phòng, chi phí hay cài đặt meta-search trong kỳ.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Cơ sở</th><th>Kênh</th><th className="text-right">Lượt bấm</th><th className="text-right">Đặt phòng</th><th className="text-right">Đêm phòng</th><th className="text-right">Doanh thu phòng</th><th className="text-right">Chi phí</th><th className="text-right">Chi phí / doanh thu</th><th className="text-right">Chi phí / đặt phòng</th><th className="text-right">Tỷ lệ đặt</th></tr></thead>
            <tbody>
              {rep.rows.map((r) => (
                <tr key={`${r.propertyId}-${r.channel}`} className="border-t border-border">
                  <td className="py-1">{r.property}</td>
                  <td>{r.label}<div className="text-xs text-muted-foreground">{META_COST_MODEL_LABEL[r.costModel]}</div></td>
                  <td className="text-right tabular-nums">{r.clicks}</td>
                  <td className="text-right tabular-nums">{r.bookings}</td>
                  <td className="text-right tabular-nums">{r.roomNights}</td>
                  <td className="text-right tabular-nums">{money(r.revenue)}</td>
                  <td className="text-right tabular-nums">{money(r.cost)}</td>
                  <td className={cn('text-right tabular-nums', b.otaCommissionPct !== null && r.costRatioPct !== null && r.costRatioPct > b.otaCommissionPct && 'text-destructive')}>{r.costRatioPct === null ? '—' : `${r.costRatioPct}%`}</td>
                  <td className="text-right tabular-nums">{r.cpa ? money(r.cpa) : '—'}</td>
                  <td className="text-right tabular-nums">{r.conversionPct === null ? '—' : `${r.conversionPct}%`}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="text-sm text-muted-foreground">
          Toàn bộ meta-search: chi phí {money(rep.total.cost)} trên doanh thu {money(rep.total.revenue)}{rep.total.costRatioPct !== null ? ` (${rep.total.costRatioPct}%)` : ''}. Cùng kỳ, hoa hồng OTA {b.otaCommissionPct !== null ? `${b.otaCommissionPct}% doanh thu (${money(b.otaCommission)} trên ${money(b.otaGross)})` : 'chưa có số'}; đặt trực tiếp khác {b.directBookings} đặt phòng, {money(b.directGross)}.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Cách tính phí từng kênh</h2>
        <ul className="divide-y divide-border text-sm">
          {mine.flatMap((p) => META_CHANNELS.map((c) => {
            const s = settings.find((x) => x.propertyId === p.id && x.channel === c);
            return (
              <li key={`${p.id}-${c}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>{p.name} · {META_CHANNEL_LABEL[c]}</span>
                <SettingForm pid={p.id} channel={c} model={s?.costModel ?? null} commissionBp={s?.commissionBp ?? 0} />
              </li>
            );
          }))}
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Nhập chi phí theo ngày</h2>
        <CostEntry props={mine.map((p) => ({ id: p.id, name: p.name }))} today={today} />
      </section>
    </div>
  );
}
