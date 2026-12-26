import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { IC_SERVICE_LABEL, IC_SERVICE_UNIT, fmtDate, type IcService } from '@lc/shared';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import type { Property } from '@/lib/api';
import { money } from '@/lib/format';
import { api, ApiError } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { DateInput } from '@/components/pms/date-input';
import { GenerateForm, InvoiceActions, RateForm } from './ic-client';

type Rate = { id: string; providerPropertyId: string; service: IcService; itemKey: string; unitPrice: string; receiverDept: string; effectiveFrom: string; createdBy: string };
type Invoice = { id: string; invoiceNo: string; fromPropertyId: string; toPropertyId: string; periodFrom: string; periodTo: string; status: 'DRAFT' | 'ISSUED' | 'VOID'; total: string; lines: number; voidReason: string | null };
type Detail = Invoice & { lines: { id: string; service: IcService; itemKey: string; description: string; quantity: number; unitPrice: string; amount: string; receiverDept: string }[]; sources: number; voucherNo: string | null; reversalVoucherNo: string | null };
type Matrix = { rows: { propertyId: string; name: string; icRevenue: string; icCost: string; net: string }[]; icRevenue: string; icCost: string; imbalance: string; pairs: { from: string; to: string; invoices: number; total: string }[] };

const STATUS: Record<Invoice['status'], string> = { DRAFT: 'Nháp', ISSUED: 'Đã phát hành', VOID: 'Đã huỷ' };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Phase 109: hoá đơn nội bộ giữa các cơ sở cùng pháp nhân (nước bình 20L, giặt là), loại trừ khi cộng toàn chuỗi */
export default async function IntercompanyPage(
  props0: { searchParams: Promise<{ from?: string; to?: string; open?: string }> }
) {
  const searchParams = await props0.searchParams;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const from = ISO.test(searchParams.from ?? '') ? searchParams.from! : `${today.slice(0, 7)}-01`;
  const to = ISO.test(searchParams.to ?? '') ? searchParams.to! : today;
  let rates: Rate[];
  try {
    rates = await api<Rate[]>('/intercompany/rates');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <p className="text-sm">Hoá đơn nội bộ chỉ dành cho kế toán, quản lý có quyền giao dịch nội bộ.</p>;
    throw e;
  }
  const [props, invoices, matrix, linen] = await Promise.all([
    api<Property[]>('/properties'),
    api<Invoice[]>('/intercompany/invoices'),
    api<Matrix>(`/intercompany/matrix?from=${from}&to=${to}`),
    api<{ code: string; name: string; isActive: boolean }[]>('/linen-items').catch(() => []),
  ]);
  const name = (id: string) => props.find((p) => p.id === id)?.name ?? id;
  const opened = searchParams.open ? await api<Detail>(`/intercompany/invoices/${searchParams.open}`).catch(() => null) : null;
  const opts = props.map((p) => ({ id: p.id, name: p.name }));
  const started = rates.length > 0 || invoices.length > 0;
  return (
    <div className="max-w-6xl space-y-6">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0"><ChevronLeft className="size-4" /> Kế toán</Link>
      <PageHeader
        title="Hoá đơn nội bộ"
        description="Nước bình 20L giao cho cơ sở chị em (sổ vỏ bình) và đồ vải giặt ở xưởng của cơ sở chị em (phiếu giặt đã nhận về) được lập hoá đơn nội bộ theo kỳ, nhân giá nội bộ hiệu lực cuối kỳ. Phát hành ghi Nợ 632 bên nhận, Có 5113 bên cung cấp; báo cáo lãi lỗ toàn chuỗi loại trừ hai khoản này. Cơ sở khác pháp nhân không dùng hoá đơn nội bộ mà phải xuất hoá đơn GTGT thật."
      />

      <section className="space-y-2">
        <h2 className="font-medium">Giá nội bộ</h2>
        {rates.length === 0 ? (
          <EmptyState title="Chưa có giá nội bộ" description="Thêm đơn giá nội bộ trước, rồi mới lập được hoá đơn theo kỳ." action={<AddSheet label="Thêm đơn giá nội bộ" variant="primary"><RateForm props={opts} linen={linen.filter((l) => l.isActive)} today={today} /></AddSheet>} />
        ) : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Cơ sở cung cấp</th><th>Dịch vụ</th><th className="text-right">Đơn giá</th><th>Bộ phận bên nhận</th><th>Hiệu lực từ</th><th>Người nhập</th></tr></thead>
            <tbody>
              {rates.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="py-1">{name(r.providerPropertyId)}</td>
                  <td>{IC_SERVICE_LABEL[r.service]}{r.itemKey !== '*' ? `: ${linen.find((l) => l.code === r.itemKey)?.name ?? r.itemKey}` : ''}</td>
                  <td className="text-right tabular-nums">{money(r.unitPrice)}/{IC_SERVICE_UNIT[r.service]}</td>
                  <td>{r.receiverDept}</td>
                  <td>{fmtDate(r.effectiveFrom)}</td>
                  <td className="text-xs text-muted-foreground">{r.createdBy}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {rates.length > 0 && <AddSheet label="Thêm đơn giá nội bộ"><RateForm props={opts} linen={linen.filter((l) => l.isActive)} today={today} /></AddSheet>}
      </section>

      {/* Chưa có giá và chưa có hoá đơn nào thì chỉ hiện một việc: thêm đơn giá (rà giao diện 26/12, C7) */}
      {started && (
      <section className="space-y-2">
        <h2 className="font-medium">Lập hoá đơn theo kỳ</h2>
        <GenerateForm props={opts} from={from} to={to} />
      </section>
      )}

      {started && (
      <section className="space-y-2">
        <h2 className="font-medium">Hoá đơn nội bộ</h2>
        {invoices.length === 0 ? <p className={ui.empty}>Chưa có hoá đơn nội bộ.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Số</th><th>Cung cấp → Nhận</th><th>Kỳ</th><th className="text-right">Tổng</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id} className={cn('border-t border-border', i.status === 'VOID' && 'text-muted-foreground')}>
                  <td className="py-1"><Link className="underline" href={`/accounting/intercompany?from=${from}&to=${to}&open=${i.id}`}>{i.invoiceNo}</Link></td>
                  <td>{name(i.fromPropertyId)} → {name(i.toPropertyId)}</td>
                  <td>{fmtDate(i.periodFrom)}–{fmtDate(i.periodTo)}</td>
                  <td className="text-right tabular-nums">{money(i.total)}</td>
                  <td>{STATUS[i.status]}{i.voidReason ? `: ${i.voidReason}` : ''}</td>
                  <td className="text-right"><InvoiceActions id={i.id} invoiceNo={i.invoiceNo} status={i.status} total={i.total} route={`${name(i.fromPropertyId)} → ${name(i.toPropertyId)}`} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {opened && (
          <div className="rounded-lg border border-border p-3 text-sm">
            <div className="mb-2 font-medium">{opened.invoiceNo} · {STATUS[opened.status]} · {opened.sources} chứng từ gốc{opened.voucherNo ? ` · chứng từ sổ ${opened.voucherNo}` : ''}{opened.reversalVoucherNo ? ` · đảo ${opened.reversalVoucherNo}` : ''}</div>
            <div className="overflow-x-auto"><table className="w-full">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Nội dung</th><th className="text-right">Số lượng</th><th className="text-right">Đơn giá</th><th className="text-right">Thành tiền</th><th>Bộ phận bên nhận</th></tr></thead>
              <tbody>
                {opened.lines.map((l) => (
                  <tr key={l.id} className="border-t border-border"><td className="py-1">{l.description}</td><td className="text-right tabular-nums">{l.quantity} {IC_SERVICE_UNIT[l.service]}</td><td className="text-right tabular-nums">{money(l.unitPrice)}</td><td className="text-right tabular-nums">{money(l.amount)}</td><td>{l.receiverDept}</td></tr>
                ))}
              </tbody>
            </table></div>
          </div>
        )}
      </section>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">Đối chiếu nội bộ theo sổ cái</h2>
        <FilterForm className="flex flex-wrap items-end gap-2 text-sm">
          <label className="block text-xs">Từ ngày<DateInput name="from" defaultValue={from} className={cn(ui.input, 'w-32')} /></label>
          <label className="block text-xs">Đến ngày<DateInput name="to" defaultValue={to} className={cn(ui.input, 'w-32')} /></label>
        </FilterForm>
        <p className={cn('text-sm', matrix.imbalance !== '0' && 'font-medium text-destructive')}>
          Doanh thu nội bộ {money(matrix.icRevenue)}, chi phí nội bộ {money(matrix.icCost)}{matrix.imbalance !== '0' ? `: lệch ${money(matrix.imbalance)}, kiểm tra chứng từ nội bộ ghi một bên` : ': khớp hai bên'}.
        </p>
        {matrix.rows.length > 0 && (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Cơ sở</th><th className="text-right">Doanh thu nội bộ (511)</th><th className="text-right">Chi phí nội bộ (632)</th><th className="text-right">Chênh</th></tr></thead>
            <tbody>
              {matrix.rows.map((r) => (
                <tr key={r.propertyId} className="border-t border-border"><td className="py-1">{r.name}</td><td className="text-right tabular-nums">{money(r.icRevenue)}</td><td className="text-right tabular-nums">{money(r.icCost)}</td><td className="text-right tabular-nums">{money(r.net)}</td></tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
