import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate, type CoaMapRow } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import type { Me, Property } from '@/lib/api';
import { money } from '@/lib/format';
import { hasPermAt } from '@/lib/perm';
import { api, ApiError } from '@/lib/server-api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { DeleteMapping, MappingForm } from './mapping-client';
import { DEPTS } from './depts';

type Mapping = CoaMapRow & { id: string; note: string | null; updatedBy: string | null };
type Vouchers = { target: string; group: string; entries: number; rows: { postingDate: string; voucherNo: string; description: string | null; debitAccount: string; creditAccount: string; debitExport: string; creditExport: string; amount: string; usaliDept: string | null; partner: string }[]; totalDebit: string; totalCredit: string; unmapped: string[] };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dept = (k: string) => DEPTS.find(([c]) => c === k)?.[1] ?? k;

/** Phase 91: ánh xạ tài khoản (TT99/2025) và chứng từ ghi sổ xuất sang MISA / FAST */
export default async function JournalExportPage(
  props0: { searchParams: Promise<{ from?: string; to?: string; p?: string; property?: string; target?: string; group?: string }> }
) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  if (!me.roles.some((r) => ['ACCOUNTANT', 'MANAGER', 'ADMIN', 'EXTERNAL_AUDITOR'].includes(r.role))) return <EmptyState title="Phần này dành cho kế toán" />;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const from = sp.from && DATE.test(sp.from) ? sp.from : `${today.slice(0, 8)}01`;
  const to = sp.to && DATE.test(sp.to) ? sp.to : today;
  const target = sp.target === 'FAST' ? 'FAST' : 'MISA';
  const group = sp.group === 'month' ? 'month' : 'day';
  const pid = props.find((p) => p.id === (sp.property ?? sp.p))?.id ?? '';
  const qs = new URLSearchParams({ from, to, target, group, ...(pid ? { propertyId: pid } : {}) }).toString();
  const canEdit = hasPermAt(me, 'GL.EXPORT', null);
  const [maps, v] = await Promise.all([
    api<{ rows: Mapping[]; hints: { accountCode: string; usaliDept: string; label: string }[] }>('/accounting/coa-mappings'),
    api<Vouchers>(`/accounting/journal-vouchers?${qs}`).catch((e) => (e instanceof ApiError ? e.message : 'Không lập được chứng từ')),
  ]);
  return (
    <div className="max-w-6xl space-y-6">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Kế toán</Link>
      <PageHeader title="Xuất chứng từ MISA" description="Lấy từ sổ cái PMS (kiểm toán đêm, thu chi, công nợ, khấu hao...), tách thành cặp Nợ / Có, đổi số tài khoản theo bảng ánh xạ bên dưới rồi xuất file nhập phần mềm kế toán. Tổng Nợ phải bằng tổng Có, lệch thì không xuất. Tài khoản không có dòng ánh xạ giữ nguyên số trên PMS (theo Thông tư 99/2025/TT-BTC)." />

      <FilterForm className="flex flex-wrap items-end gap-2 text-sm">
        <label>Từ ngày<DateInput name="from" defaultValue={from} className={cn(ui.input, 'mt-1 w-36')} /></label>
        <label>Đến ngày<DateInput name="to" defaultValue={to} className={cn(ui.input, 'mt-1 w-36')} /></label>
        <PropertyGate name="property"><label>Cơ sở<select name="property" aria-label="Cơ sở" defaultValue={pid} className={cn(ui.input, 'mt-1 w-48')}><option value="">Toàn chuỗi</option>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></PropertyGate>
        <label>Phần mềm<select name="target" defaultValue={target} className={cn(ui.input, 'mt-1 w-32')}><option value="MISA">MISA</option><option value="FAST">FAST</option></select></label>
        <label>Gộp<select name="group" defaultValue={group} className={cn(ui.input, 'mt-1 w-48')}><option value="day">Từng chứng từ (ngày)</option><option value="month">Chứng từ ghi sổ theo tháng</option></select></label>
      </FilterForm>

      {typeof v === 'string' ? <p role="alert" className="text-sm text-destructive">{v}</p> : (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{v.entries} chứng từ PMS, {v.rows.length} dòng Nợ / Có. Tổng phát sinh {money(v.totalDebit)} (Nợ = Có). {fmtDate(from)} đến {fmtDate(to)}.</span>
            <ExportButtons href={`/accounting/export/vouchers?${qs}`} csv csvLabel={`CSV nhập ${target}`} />
          </div>
          {v.unmapped.length > 0 && <p className="text-xs text-muted-foreground">Giữ nguyên số tài khoản PMS (chưa ánh xạ): {v.unmapped.join(', ')}</p>}
          {v.rows.length === 0 ? <EmptyState title="Không có chứng từ trong kỳ" /> : (
            <div tabIndex={0} role="region" aria-label="Bảng bút toán xuất" className="max-h-[28rem] overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground"><tr><th className="p-2 font-normal">Ngày</th><th className="p-2 font-normal">Số CT</th><th className="p-2 font-normal max-lg:min-w-[12rem]">Diễn giải</th><th className="p-2 font-normal">TK Nợ</th><th className="p-2 font-normal">TK Có</th><th className="p-2 text-right font-normal">Số tiền</th><th className="p-2 font-normal">Bộ phận</th></tr></thead>
                <tbody>
                  {v.rows.slice(0, 500).map((r, i) => (
                    <tr key={i} className="border-t">
                      <td className="p-2 whitespace-nowrap">{fmtDate(r.postingDate)}</td>
                      <td className="p-2 whitespace-nowrap">{r.voucherNo}</td>
                      <td className="p-2">{r.description}</td>
                      <td className="p-2 tabular-nums">{r.debitExport}{r.debitExport !== r.debitAccount && <span className="text-xs text-muted-foreground"> ({r.debitAccount})</span>}</td>
                      <td className="p-2 tabular-nums">{r.creditExport}{r.creditExport !== r.creditAccount && <span className="text-xs text-muted-foreground"> ({r.creditAccount})</span>}</td>
                      <td className="p-2 text-right tabular-nums">{money(r.amount)}</td>
                      <td className="p-2 text-xs">{r.usaliDept ? dept(r.usaliDept) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {v.rows.length > 500 && <p className="p-2 text-xs text-muted-foreground">Xem trước 500 dòng đầu; file tải về có đủ {v.rows.length} dòng.</p>}
            </div>
          )}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">Bảng ánh xạ tài khoản</h2>
        <p className="text-sm text-muted-foreground">Ưu tiên: đúng phần mềm và bộ phận, rồi đúng phần mềm, rồi dòng chung theo bộ phận, rồi dòng chung. Ví dụ doanh thu phòng 5113 bộ phận Phòng → 51131, doanh thu spa 5113 bộ phận Spa → 51132.</p>
        {maps.rows.length === 0 ? <p className={ui.empty}>Chưa có dòng ánh xạ: mọi tài khoản xuất đúng số trên PMS.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal">Phần mềm</th><th className="py-1 font-normal">TK PMS</th><th className="py-1 font-normal">Bộ phận</th><th className="py-1 font-normal">TK xuất</th><th className="py-1 font-normal">Ghi chú</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>{maps.rows.map((m) => <tr key={m.id} className="border-t"><td className="py-1.5">{m.target === 'ALL' ? 'Cả hai' : m.target}</td><td className="py-1.5 tabular-nums">{m.accountCode}</td><td className="py-1.5">{dept(m.usaliDept)}</td><td className="py-1.5 font-medium tabular-nums">{m.exportCode}</td><td className="py-1.5 text-xs text-muted-foreground">{m.note}</td><td className="py-1.5 text-right">{canEdit && <DeleteMapping id={m.id} />}</td></tr>)}</tbody>
          </table></div>
        )}
        {canEdit && <MappingForm />}
        <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Các nhóm thường cần ánh xạ</summary><ul className="mt-2 list-disc space-y-0.5 pl-5">{maps.hints.map((h) => <li key={`${h.accountCode}|${h.usaliDept}`}>{h.accountCode}{h.usaliDept ? ` · ${dept(h.usaliDept)}` : ''}: {h.label}</li>)}</ul></details>
      </section>
    </div>
  );
}
