import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, SEGMENT_LABEL, type Segment } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { DateInput } from '@/components/pms/date-input';
import { ExportButtons } from '@/components/pms/export-buttons';
import { Alert } from '@/components/ui/alert';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { NoAccess } from '@/components/pms/no-access';

type Row = {
  segment: Segment; bookings: number; roomNights: number; compNights: number; netRevenue: string; promo: string; commission: string;
  gross: string; variableCost: string; compCost: string; contribution: string; adr: string; contributionPerNight: string; marginBp: number | null;
};
type Cost = { supplies: string; laundry: string; utilities: string; utilityPct: number; total: string; occupiedNights: number; cpor: string };
type PropertyReport = { property: { id: string; name: string }; from: string; to: string; cost: Cost; rows: Row[]; totals: Row; longStayNights: number; commissionBasis: Record<'ACCRUED' | 'CONTRACT' | 'CHANNEL' | 'NONE', number> };
type ChainReport = {
  from: string; to: string; rows: Row[]; totals: Row; longStayNights: number; utilityPct: number;
  properties: { id: string; name: string; cpor: string; occupiedNights: number; variableCost: string; contribution: string; gross: string; marginBp: number | null }[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const pct = (bp: number | null) => (bp === null ? '–' : `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`);
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/**
 * Phase 148: lợi nhuận góp theo phân khúc khách. Doanh thu phòng đã ghi (net) cộng lại phần khuyến mãi thành giá gốc, rồi trừ khuyến mãi,
 * hoa hồng kênh và chi phí biến đổi mỗi đêm phòng có khách (CPOR: vật tư phòng, giặt là nội bộ, phần điện nước của khối phòng).
 */
export default async function SegmentMarginPage(
  props0: { searchParams: Promise<{ property?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'RM.SEGMENT', p.id) && p.kind !== 'SPA' && p.kind !== 'RESTAURANT');
  if (!mine.length) return <NoAccess what="xem lợi nhuận theo phân khúc" who="quản lý, kế toán và kinh doanh" code="RM.SEGMENT" />;
  const today = vnToday();
  const from = DAY.test(searchParams.from ?? '') ? searchParams.from! : `${today.slice(0, 7)}-01`;
  const to = DAY.test(searchParams.to ?? '') ? searchParams.to! : today;
  const chainOk = mine.length > 1;
  const sel = searchParams.property === 'ALL' && chainOk ? 'ALL' : mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const q = new URLSearchParams({ from, to }).toString();

  let rows: Row[];
  let totals: Row;
  let prop: PropertyReport | null = null;
  let chain: ChainReport | null = null;
  try {
    if (sel === 'ALL') {
      chain = await api<ChainReport>(`/segment-margin?${q}`);
      ({ rows, totals } = chain);
    } else {
      prop = await api<PropertyReport>(`/properties/${sel}/segment-margin?${q}`);
      ({ rows, totals } = prop);
    }
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được lợi nhuận theo phân khúc.'}</Alert>;
  }
  const longStay = (chain ?? prop)!.longStayNights;
  const active = rows.filter((r) => r.roomNights > 0 || BigInt(r.netRevenue) !== 0n);

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Lãi góp theo phân khúc"
        description={`Mỗi phân khúc: doanh thu phòng theo giá gốc (chưa phí phục vụ, VAT), trừ khuyến mãi và đêm miễn phí, hoa hồng kênh, chi phí biến đổi mỗi đêm phòng. Lưu trú từ ${longStay} đêm tính là dài ngày; đặt phòng thuộc sự kiện hoặc phân khúc đoàn tính là MICE.`}
      />
      <FilterForm className="flex flex-wrap items-end gap-2 text-sm">
        <PropertyGate name="property"><label className="block text-xs">
          Cơ sở
          <select name="property" aria-label="Cơ sở" defaultValue={sel} className={cn(ui.input, 'block w-56')}>
            {chainOk && <option value="ALL">Toàn chuỗi ({mine.length} cơ sở)</option>}
            {mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label></PropertyGate>
        <label className="block text-xs">
          Từ ngày
          <div className="w-36"><DateInput name="from" aria-label="Từ ngày" defaultValue={from} className={ui.input} /></div>
        </label>
        <label className="block text-xs">
          Đến ngày
          <div className="w-36"><DateInput name="to" aria-label="Đến ngày" defaultValue={to} className={ui.input} /></div>
        </label>
        <ExportButtons href={`/revenue/segment-margin/export?${new URLSearchParams({ from, to, property: sel })}`} className="ml-auto" />
      </FilterForm>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Doanh thu theo giá gốc" value={`${vnd(totals.gross)} ₫`} />
        <Stat label="Lợi nhuận góp" value={`${vnd(totals.contribution)} ₫`} note={`Biên ${pct(totals.marginBp)}`} />
        <Stat label="Đêm phòng bán" value={vnd(totals.roomNights)} note={totals.compNights ? `${totals.compNights} đêm miễn phí` : undefined} />
        {prop ? (
          <Stat label="Chi phí biến đổi mỗi đêm (CPOR)" value={`${vnd(prop.cost.cpor)} ₫`} note={`${vnd(prop.cost.occupiedNights)} đêm có khách`} />
        ) : (
          <Stat label="Lợi nhuận góp mỗi đêm" value={`${vnd(totals.contributionPerNight)} ₫`} />
        )}
      </div>

      {active.length === 0 ? (
        <EmptyState title={`Chưa có đêm phòng bán hoặc tiền phòng đã ghi từ ${fmtDate(from)} đến ${fmtDate(to)}`} />
      ) : (
        <section className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-2">Phân khúc</th>
                <th className="p-2 text-right">Đặt phòng</th>
                <th className="p-2 text-right">Đêm phòng</th>
                <th className="p-2 text-right">Giá gốc</th>
                <th className="p-2 text-right">Khuyến mãi, miễn phí</th>
                <th className="p-2 text-right">Hoa hồng</th>
                <th className="p-2 text-right">Chi phí biến đổi</th>
                <th className="p-2 text-right">Lợi nhuận góp</th>
                <th className="p-2 text-right">Mỗi đêm</th>
                <th className="w-40 p-2">Biên lợi nhuận góp</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const empty = r.roomNights === 0 && BigInt(r.netRevenue) === 0n;
                const margin = r.marginBp === null ? 0 : Math.max(0, Math.min(100, r.marginBp / 100));
                return (
                  <tr key={r.segment} className={cn('border-t border-border', empty && 'text-muted-foreground')}>
                    <td className="p-2 font-medium">{SEGMENT_LABEL[r.segment]}</td>
                    <td className="p-2 text-right tabular-nums">{r.bookings}</td>
                    <td className="p-2 text-right tabular-nums">{r.roomNights}{r.compNights ? <span className="block text-xs text-muted-foreground">{r.compNights} miễn phí</span> : null}</td>
                    <td className="p-2 text-right tabular-nums">{vnd(r.gross)}<span className="block text-xs text-muted-foreground">ADR {vnd(r.adr)}</span></td>
                    <td className="p-2 text-right tabular-nums">{vnd(r.promo)}</td>
                    <td className="p-2 text-right tabular-nums">{vnd(r.commission)}</td>
                    <td className="p-2 text-right tabular-nums">{vnd(r.variableCost)}</td>
                    <td className={cn('p-2 text-right font-medium tabular-nums', BigInt(r.contribution) < 0n && 'text-destructive')}>{vnd(r.contribution)}</td>
                    <td className="p-2 text-right tabular-nums">{vnd(r.contributionPerNight)}</td>
                    <td className="p-2">
                      {empty ? '–' : (
                        <span className="flex items-center gap-2">
                          <span className="h-2 flex-1 rounded-full bg-muted"><span className="block h-2 rounded-full bg-primary" style={{ width: `${margin}%` }} /></span>
                          <span className="w-12 text-right tabular-nums">{pct(r.marginBp)}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-border font-medium">
              <tr>
                <td className="p-2">Tổng</td>
                <td className="p-2 text-right tabular-nums">{totals.bookings}</td>
                <td className="p-2 text-right tabular-nums">{totals.roomNights}</td>
                <td className="p-2 text-right tabular-nums">{vnd(totals.gross)}</td>
                <td className="p-2 text-right tabular-nums">{vnd(totals.promo)}</td>
                <td className="p-2 text-right tabular-nums">{vnd(totals.commission)}</td>
                <td className="p-2 text-right tabular-nums">{vnd(totals.variableCost)}</td>
                <td className="p-2 text-right tabular-nums">{vnd(totals.contribution)}</td>
                <td className="p-2 text-right tabular-nums">{vnd(totals.contributionPerNight)}</td>
                <td className="p-2 text-right tabular-nums">{pct(totals.marginBp)}</td>
              </tr>
            </tfoot>
          </table>
        </section>
      )}

      {prop && (
        <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
          <h2 className="font-semibold">Chi phí biến đổi trong kỳ</h2>
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            <dt className="text-muted-foreground">Vật tư xuất kho cho khối phòng</dt><dd className="tabular-nums">{vnd(prop.cost.supplies)} ₫</dd>
            <dt className="text-muted-foreground">Giặt là, nước uống nội bộ (632 khối phòng)</dt><dd className="tabular-nums">{vnd(prop.cost.laundry)} ₫</dd>
            <dt className="text-muted-foreground">Điện nước × {prop.cost.utilityPct}% khối phòng</dt><dd className="tabular-nums">{vnd(prop.cost.utilities)} ₫</dd>
            <dt className="font-medium">Cộng, chia {vnd(prop.cost.occupiedNights)} đêm có khách (gồm phòng nội bộ)</dt><dd className="font-medium tabular-nums">{vnd(prop.cost.total)} ₫ → {vnd(prop.cost.cpor)} ₫/đêm</dd>
          </dl>
          <p className="text-xs text-muted-foreground">
            Hoa hồng: {prop.commissionBasis.ACCRUED} đặt phòng theo hoa hồng đại lý đã ghi nhận, {prop.commissionBasis.CONTRACT} theo hợp đồng giá, {prop.commissionBasis.CHANNEL} theo % hoa hồng khai cho kênh, {prop.commissionBasis.NONE} không có hoa hồng.
            Kênh OTA chưa khai % hoa hồng thì hoa hồng tính bằng 0: khai ở Điều tiết kênh OTA.
          </p>
        </section>
      )}

      {chain && (
        <section className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr><th className="p-2">Cơ sở</th><th className="p-2 text-right">Đêm có khách</th><th className="p-2 text-right">CPOR</th><th className="p-2 text-right">Chi phí biến đổi</th><th className="p-2 text-right">Lợi nhuận góp</th><th className="p-2 text-right">Biên</th></tr>
            </thead>
            <tbody>
              {chain.properties.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="p-2"><a className="underline-offset-2 hover:underline" href={`/revenue/segment-margin?${new URLSearchParams({ property: p.id, from, to })}`}>{p.name}</a></td>
                  <td className="p-2 text-right tabular-nums">{vnd(p.occupiedNights)}</td>
                  <td className="p-2 text-right tabular-nums">{vnd(p.cpor)}</td>
                  <td className="p-2 text-right tabular-nums">{vnd(p.variableCost)}</td>
                  <td className="p-2 text-right tabular-nums">{vnd(p.contribution)}</td>
                  <td className="p-2 text-right tabular-nums">{pct(p.marginBp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-2 text-xs text-muted-foreground">Mỗi cơ sở dùng CPOR của chính nó; điện nước tính {chain.utilityPct}% cho khối phòng.</p>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}
