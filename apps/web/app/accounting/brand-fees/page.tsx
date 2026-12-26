import { MonthInput } from '@/components/pms/month-input';
import { FilterForm } from '@/components/pms/filter-form';
import { fmtDate } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { PageHeader } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import type { Property } from '@/lib/api';
import { money } from '@/lib/format';
import { api, ApiError } from '@/lib/server-api';
import { RuleForm, type Rule } from './rule-client';
import { ui } from '@/lib/ui';

type Row = { propertyId: string; month: string; keys: number; roomRevenue: string; netRevenue: string; royalty: string; marketing: string; tech: string; mgmt: string; total: string };

/** Phase 78: phí thương hiệu, quỹ tiếp thị chung, công nghệ, quản lý theo cơ sở; bảng kê lập khi khoá sổ tháng */
export default async function BrandFeesPage(props0: { searchParams: Promise<{ month?: string }> }) {
  const searchParams = await props0.searchParams;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(searchParams.month ?? '') ? searchParams.month! : today.slice(0, 7);
  let rules: Rule[];
  try {
    rules = await api<Rule[]>('/brand-fees/rules');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <p className="text-sm">Phí thương hiệu toàn chuỗi chỉ dành cho kế toán, quản lý toàn chuỗi.</p>;
    throw e;
  }
  const [props, statements] = await Promise.all([api<Property[]>('/properties'), api<Row[]>(`/brand-fees/statements?month=${month}`)]);
  const closed = statements.length > 0;
  const rows = closed ? statements : await api<Row[]>(`/brand-fees/preview?month=${month}`);
  const name = new Map(props.map((p) => [p.id, p.name]));
  const sum = (k: keyof Row) => rows.reduce((a, r) => a + BigInt(r[k] as string), 0n).toString();
  return (
    <div className="max-w-6xl space-y-6">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0"><ChevronLeft className="size-4" /> Kế toán</Link>
      <PageHeader title="Phí thương hiệu, quản lý" description="Phí thương hiệu và quỹ tiếp thị tính trên doanh thu phòng thuần (TK 511 bộ phận phòng trừ giảm trừ 521), cộng phần thu theo số phòng; phí quản lý tính trên tổng doanh thu thuần. Bảng kê tháng lập tự động khi khoá sổ tháng và không sửa được. Đây là bảng kê quản trị, không tự ghi sổ cái: cơ sở thuộc pháp nhân khác thì kế toán lập hoá đơn theo bảng kê." />
      <section className="space-y-2">
        <h2 className="font-medium">Quy tắc theo cơ sở</h2>
        <ul className="divide-y divide-border text-sm">
          {props.map((p) => {
            const r = rules.find((x) => x.propertyId === p.id) ?? null;
            return (
              <li key={p.id} className="py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{p.name}</span>
                  <span className="text-xs text-muted-foreground">{r ? `${r.isActive ? '' : '(tạm ngừng) '}thương hiệu ${r.royaltyBp / 100}%, tiếp thị ${r.marketingBp / 100}% + ${money(r.marketingPerKey)}/phòng, công nghệ ${money(r.techPerKey)}/phòng, quản lý ${r.mgmtBp / 100}% · từ ${fmtDate(r.effectiveFrom)}` : 'Chưa có quy tắc'}</span>
                </div>
                <RuleForm pid={p.id} rule={r} today={today} />
              </li>
            );
          })}
        </ul>
      </section>
      {/* Chưa cơ sở nào có quy tắc thì chỉ hiện một việc: đặt quy tắc (rà giao diện 26/12, C7) */}
      {(rules.length > 0 || rows.length > 0) && (
      <section className="space-y-2">
        <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
          <h2 className="font-medium">Bảng kê tháng</h2>
          <MonthInput name="month" required defaultValue={month} aria-label="Tháng" />
          {closed ? <ExportButtons href={`/accounting/brand-fees/export?month=${month}`} csv /> : <span className="text-xs text-muted-foreground">Tháng chưa khoá sổ: số tạm tính tới hôm nay</span>}
        </FilterForm>
        {rows.length === 0 ? <p className={ui.empty}>Không có cơ sở nào có quy tắc phí trong tháng này.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Cơ sở</th><th className="text-right">Phòng</th><th className="text-right">DT phòng thuần</th><th className="text-right">Thương hiệu</th><th className="text-right">Tiếp thị</th><th className="text-right">Công nghệ</th><th className="text-right">Quản lý</th><th className="text-right">Cộng</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.propertyId} className="border-t border-border">
                  <td className="py-1">{name.get(r.propertyId) ?? r.propertyId}</td>
                  <td className="text-right tabular-nums">{r.keys}</td>
                  <td className="text-right tabular-nums">{money(r.roomRevenue)}</td>
                  <td className="text-right tabular-nums">{money(r.royalty)}</td>
                  <td className="text-right tabular-nums">{money(r.marketing)}</td>
                  <td className="text-right tabular-nums">{money(r.tech)}</td>
                  <td className="text-right tabular-nums">{money(r.mgmt)}</td>
                  <td className="text-right font-medium tabular-nums">{money(r.total)}</td>
                </tr>
              ))}
              <tr className="border-t border-border font-medium"><td className="py-1">Cộng</td><td /><td className="text-right tabular-nums">{money(sum('roomRevenue'))}</td><td className="text-right tabular-nums">{money(sum('royalty'))}</td><td className="text-right tabular-nums">{money(sum('marketing'))}</td><td className="text-right tabular-nums">{money(sum('tech'))}</td><td className="text-right tabular-nums">{money(sum('mgmt'))}</td><td className="text-right tabular-nums">{money(sum('total'))}</td></tr>
            </tbody>
          </table></div>
        )}
      </section>
      )}
    </div>
  );
}
