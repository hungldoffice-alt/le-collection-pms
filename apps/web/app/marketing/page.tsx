import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, codeLabel } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { DateInput } from '@/components/pms/date-input';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { NewCampaign, SpendForm } from './marketing-client';
import { ui } from '@/lib/ui';

type Campaign = { id: string; code: string; name: string; propertyId: string | null; channel: string | null; startDate: string | null; endDate: string | null; isActive: boolean; totalSpend: string };
type Row = { key: string; label: string; bookings: number; roomNights: number; gross: string; commission: string; promoDiscount: string; adSpend: string; net: string; acquisitionCost: string; roiBp: number | null };
type Roi = { channels: Row[]; campaigns: Row[]; total: { gross: string; commission: string; promoDiscount: string; adSpend: string; net: string; acquisitionCost: string; roiBp: number | null }; chainSpendIncluded: boolean };
const vnd = (s: string) => Number(s).toLocaleString('vi-VN');
const ratio = (bp: number | null) => (bp === null ? '' : `${(bp / 10000).toFixed(2)}×`);

function RoiTable({ rows, first, codes }: { rows: Row[]; first: string; codes?: boolean }) {
  if (!rows.length) return <p className={ui.empty}>Không có đặt phòng trong kỳ.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-muted-foreground"><tr><th className="py-1">{first}</th><th className="text-right">Đặt phòng</th><th className="text-right">Đêm phòng</th><th className="text-right">Doanh thu phòng</th><th className="text-right">Hoa hồng</th><th className="text-right">Giảm giá KM</th><th className="text-right">Quảng cáo</th><th className="text-right">Ròng</th><th className="text-right" title="Ròng / (hoa hồng + giảm giá + quảng cáo)">Hiệu quả</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-border">
              <td className="py-1">{codes ? codeLabel(r.label) : r.label}</td>
              <td className="text-right tabular-nums">{r.bookings}</td><td className="text-right tabular-nums">{r.roomNights}</td>
              <td className="text-right tabular-nums">{vnd(r.gross)}</td><td className="text-right tabular-nums">{vnd(r.commission)}</td>
              <td className="text-right tabular-nums">{vnd(r.promoDiscount)}</td><td className="text-right tabular-nums">{vnd(r.adSpend)}</td>
              <td className={cn('text-right font-medium tabular-nums', Number(r.net) < 0 && 'text-destructive')}>{vnd(r.net)}</td>
              <td className="text-right tabular-nums">{ratio(r.roiBp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Phase 71: chiến dịch tiếp thị (UTM), chi phí quảng cáo, lợi nhuận ròng theo kênh / chiến dịch */
export default async function MarketingPage(
  props0: { searchParams: Promise<{ p?: string; property?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SM.CAMPAIGN', p.id) || hasPermAt(me, 'SM.COMMISSION', p.id) || hasPermAt(me, 'GL.JV', p.id));
  if (!mine.length) return <EmptyState title="Chỉ kinh doanh, quản lý, kế toán xem được hiệu quả tiếp thị" />;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const iso = (v: string | undefined, d: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d);
  const from = iso(searchParams.from, `${today.slice(0, 7)}-01`);
  const to = iso(searchParams.to, today);
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? '';
  const chain = me.roles.some((r) => r.propertyId === null && ['ADMIN', 'MANAGER', 'SALES'].includes(r.role));
  const [campaigns, roi] = await Promise.all([
    api<Campaign[]>('/marketing/campaigns'),
    api<Roi>(`/marketing/roi?from=${from}&to=${to}${pid ? `&propertyId=${pid}` : ''}`),
  ]);
  const editable = mine.filter((p) => hasPermAt(me, 'SM.CAMPAIGN', p.id));
  const pname = new Map(props.map((p) => [p.id, p.name]));
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Hiệu quả tiếp thị" description="Mỗi chiến dịch có mã trùng utm_campaign trên đường dẫn quảng cáo (ví dụ /book?utm_source=facebook&utm_campaign=tet-2027). Đặt phòng qua đường dẫn đó được gắn nguồn. Doanh thu ròng = doanh thu phòng trừ hoa hồng đại lý / OTA đã ghi nhận và chi phí quảng cáo." />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1"><option value="">Mọi cơ sở được xem</option>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <DateInput name="from" defaultValue={from} className="rounded-md border border-border bg-background px-2 py-1" aria-label="Từ ngày đến" />
        <DateInput name="to" defaultValue={to} className="rounded-md border border-border bg-background px-2 py-1" aria-label="Đến ngày đến" />
      </FilterForm>
      <p className="text-sm">Kỳ {fmtDate(from)}–{fmtDate(to)} (theo ngày đến): doanh thu phòng {vnd(roi.total.gross)} ₫, ròng {vnd(roi.total.net)} ₫{roi.total.roiBp !== null ? `, hiệu quả ${ratio(roi.total.roiBp)}` : ''}.{!roi.chainSpendIncluded && ' Chi phí chiến dịch chung cả chuỗi chỉ tính khi xem mọi cơ sở bằng tài khoản toàn chuỗi.'}</p>
      <section className="space-y-2"><h2 className="font-medium">Theo kênh</h2><RoiTable rows={roi.channels} first="Kênh" codes /></section>
      <section className="space-y-2"><h2 className="font-medium">Theo chiến dịch</h2><RoiTable rows={roi.campaigns} first="Chiến dịch" /></section>
      <section className="space-y-2">
        <h2 className="font-medium">Chiến dịch</h2>
        {editable.length > 0 && <NewCampaign props={editable.map((p) => ({ id: p.id, name: p.name }))} chain={chain} />}
        {campaigns.length === 0 ? <p className={ui.empty}>Chưa có chiến dịch.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Mã</th><th>Tên</th><th>Phạm vi</th><th>Kênh</th><th>Thời gian</th><th className="text-right">Tổng chi</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {campaigns.map((c) => (
                <tr key={c.id} className={cn('border-t border-border align-top', !c.isActive && 'text-muted-foreground')}>
                  <td className="py-1 font-mono text-xs">{c.code}</td><td>{c.name}</td>
                  <td>{c.propertyId ? pname.get(c.propertyId) ?? c.propertyId : 'Cả chuỗi'}</td><td>{codeLabel(c.channel)}</td>
                  <td className="text-xs">{c.startDate ? fmtDate(c.startDate) : ''}{c.endDate ? `–${fmtDate(c.endDate)}` : ''}</td>
                  <td className="text-right tabular-nums">{vnd(c.totalSpend)}</td>
                  <td>{(c.propertyId ? hasPermAt(me, 'SM.CAMPAIGN', c.propertyId) : chain) && <SpendForm id={c.id} today={today} active={c.isActive} />}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
