import { FilterForm } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDateTime } from '@lc/shared';
import { Money, PageHeader } from '@/components/pms/layout';
import type { Me } from '@/lib/api';
import { api, apiOr404 } from '@/lib/server-api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { AccrueButton, TermsForm } from './terms-client';
import type { Production } from './types';

const mmYYYY = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;

/** Phase 106: điều khoản đoàn (FOC) và thưởng sản lượng năm của hợp đồng đại lý / hãng lữ hành */
export default async function ContractWholesalePage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ year?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const year = /^\d{4}$/.test(searchParams.year ?? '') ? Number(searchParams.year) : undefined;
  const [me, p] = await Promise.all([api<Me>('/auth/me'), apiOr404<Production>(`/contracts/${params.id}/production${year ? `?year=${year}` : ''}`)]);
  const c = p.contract;
  const has = (...roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === c.propertyId)));
  const now = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
  const period = String(p.year) === now.slice(0, 4) ? now : `${p.year}-12`;
  return (
    <div className="space-y-5">
      <Link href={`/sales?property=${c.propertyId}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Đại lý, hợp đồng</Link>
      <PageHeader title={`${c.agent.name}: hợp đồng ${c.code}`} description="Phòng miễn phí cho đoàn và thưởng sản lượng năm" />
      {has('SALES', 'MANAGER') && (
        <section className="space-y-2 rounded-lg border border-border p-4">
          <h2 className="font-medium">Điều khoản</h2>
          <TermsForm id={c.id} focPerPaid={c.focPerPaid} focMaxPerGroup={c.focMaxPerGroup} tiers={c.tiers} />
        </section>
      )}
      <section className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="font-medium">Sản lượng năm {p.year}</h2>
          <FilterForm className="flex items-center gap-2 text-sm">
            <label htmlFor="ct-year" className="text-muted-foreground">Năm</label>
            <input id="ct-year" name="year" defaultValue={p.year} className={cn(ui.input, 'w-24')} inputMode="numeric" />
          </FilterForm>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-muted p-3"><div className="text-xs text-muted-foreground">Phòng-đêm đã ở</div><div className="text-2xl font-semibold tabular-nums">{p.roomNights}</div></div>
          <div className="rounded-lg bg-muted p-3"><div className="text-xs text-muted-foreground">Doanh thu phòng thuần</div><div className="text-2xl font-semibold"><Money value={p.base} /></div></div>
          <div className="rounded-lg bg-muted p-3"><div className="text-xs text-muted-foreground">Bậc đạt</div><div className="text-2xl font-semibold">{p.tier ? `${p.tier.rebateBp / 100}%` : 'Chưa đạt'}</div>{p.next && <div className="text-xs text-muted-foreground">còn {p.toNext} phòng-đêm tới bậc {p.next.rebateBp / 100}%</div>}</div>
          <div className="rounded-lg bg-muted p-3"><div className="text-xs text-muted-foreground">Thưởng phải trả / đã trích</div><div className="text-lg font-semibold"><Money value={p.rebate} /> / <Money value={p.accrued} /></div></div>
        </div>
        <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Tháng</th><th className="text-right">Phòng-đêm</th><th className="text-right">Doanh thu phòng thuần</th></tr></thead>
          <tbody>
            {p.months.map((m) => <tr key={m.month} className="border-t border-border"><td className="py-1.5">{mmYYYY(m.month)}</td><td className="text-right tabular-nums">{m.roomNights}</td><td className="text-right"><Money value={m.net} /></td></tr>)}
            {p.months.length === 0 && <tr><td colSpan={3} className="py-2 text-muted-foreground">Chưa có đêm nào qua kiểm toán đêm.</td></tr>}
          </tbody>
        </table></div>
        <p className="text-xs text-muted-foreground">Chỉ tính đêm đã ghi tiền phòng qua kiểm toán đêm của đặt phòng theo hợp đồng này; đêm miễn phí (FOC) và phần gói ăn sáng không tính.</p>
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Trích trước thưởng (Nợ 521 / Có 3388)</h2>
          {has('ACCOUNTANT', 'MANAGER') && c.tiers.length > 0 && <AccrueButton id={c.id} period={period} label={`Trích đến hết ${mmYYYY(period)}`} />}
        </div>
        {/* Ô có đệm ngang: trước đây cột "Ghi kỳ này" (căn phải) dính liền cột "Người trích" (căn trái) */}
        <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Kỳ</th><th className="text-right">Phòng-đêm luỹ kế</th><th className="text-right">Tỷ lệ</th><th className="text-right">Thưởng luỹ kế</th><th className="text-right">Ghi kỳ này</th><th>Người trích</th></tr></thead>
          <tbody>
            {p.accruals.map((a) => (
              <tr key={a.period} className="border-t border-border">
                <td className="py-1.5">{mmYYYY(a.period)}</td>
                <td className="text-right tabular-nums">{a.roomNights}</td>
                <td className="text-right">{a.rebateBp / 100}%</td>
                <td className="text-right"><Money value={a.cumulative} /></td>
                <td className="text-right"><Money value={a.delta} /></td>
                <td className="text-xs text-muted-foreground">{a.createdBy}, {fmtDateTime(a.createdAt)}</td>
              </tr>
            ))}
            {p.accruals.length === 0 && <tr><td colSpan={6} className="py-2 text-muted-foreground">Chưa trích kỳ nào.</td></tr>}
          </tbody>
        </table></div>
      </section>
    </div>
  );
}
