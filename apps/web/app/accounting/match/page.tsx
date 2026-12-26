import { fmtDate, fmtDateTime } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { LinkTabs } from '@/components/ui/link-tabs';
import { vnd, type Me, type MatchInvoice } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { ApproveVarianceButton } from './match-client';
import { NoAccess } from '@/components/pms/no-access';

const TABS = [
  { key: 'VARIANCE', label: 'Lệch, chờ duyệt' },
  { key: 'VARIANCE_APPROVED', label: 'Đã duyệt chênh lệch' },
  { key: 'MATCHED', label: 'Khớp' },
] as const;
const FLAG_VI: Record<string, string> = { PRICE: 'giá', QTY: 'số lượng', NO_GRN: 'chưa nhập kho', OVER_PO: 'vượt số đặt' };

/**
 * Phase 49: hoá đơn nhà cung cấp so với đơn mua và phiếu nhập kho. Lệch quá ngưỡng thì không trả tiền được
 * cho đến khi quản lý (không phải người lập hoá đơn) ký duyệt chênh lệch, có lý do, ghi nhật ký.
 */
export default async function MatchPage(props: { searchParams: Promise<{ status?: string }> }) {
  const searchParams = await props.searchParams;
  const status = TABS.some((t) => t.key === searchParams.status) ? (searchParams.status as string) : 'VARIANCE';
  const [me, list] = await Promise.all([api<Me>('/auth/me'), api<MatchInvoice[]>(`/accounting/purchase-invoices/match?status=${status}`).catch((e) => { if (e instanceof ApiError && e.status === 403) return null; throw e; })]);
  // Đối chiếu gom hoá đơn mọi cơ sở nên máy chủ chỉ cho kế toán, quản lý cấp chuỗi
  if (!list) return <NoAccess what="đối chiếu hoá đơn đầu vào với đơn mua và phiếu nhập" who="kế toán và quản lý cấp toàn chuỗi" />;
  const isManager = me.roles.some((r) => r.role === 'ADMIN' || r.role === 'MANAGER');
  return (
    <div className="space-y-4">
      <Link href="/accounting?tab=purchases" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Hoá đơn đầu vào</Link>
      <PageHeader title="Đối chiếu 3 chiều" description="So đơn giá và số lượng trên hoá đơn với đơn mua (PO) và phiếu nhập kho. Hoá đơn lệch quá ngưỡng bị chặn thanh toán đến khi quản lý duyệt chênh lệch." />
      <LinkTabs active={status} items={TABS.map((t) => ({ key: t.key, label: t.label, href: `/accounting/match?status=${t.key}` }))} />
      {list.length === 0 ? (
        <EmptyState title={status === 'VARIANCE' ? 'Không có hoá đơn lệch chờ duyệt' : 'Chưa có hoá đơn'} />
      ) : (
        <div className="space-y-3">
          {list.map((i) => (
            <div key={i.id} className="space-y-2 rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-mono">{i.serial}/{i.invoiceNo}</span>
                <span className="font-medium">{i.supplier.name}</span>
                <span className="text-muted-foreground">{fmtDate(i.invoiceDate)}</span>
                {i.purchaseOrder && <span className="text-muted-foreground">Đơn mua {i.purchaseOrder.orderNo}</span>}
                <span className="ml-auto tabular-nums">Tiền hàng {vnd(i.net)} · tổng {vnd(i.total)}</span>
              </div>
              {i.matchDetail && (
                <>
                  <ul className="list-disc pl-5 text-xs">{i.matchDetail.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-left text-muted-foreground"><tr><th className="py-1">Mặt hàng</th><th className="text-right">SL đặt</th><th className="text-right">SL nhận</th><th className="text-right">SL hoá đơn</th><th className="text-right">Giá PO</th><th className="text-right">Giá hoá đơn</th><th className="pl-3">Lệch</th></tr></thead>
                      <tbody>
                        {i.matchDetail.lines.map((l) => (
                          <tr key={l.item} className="border-t border-border">
                            <td className="py-1">{l.item}</td>
                            <td className="text-right tabular-nums">{l.poQty}</td>
                            <td className="text-right tabular-nums">{l.grnQty}</td>
                            <td className="text-right tabular-nums">{l.invQty}</td>
                            <td className="text-right tabular-nums">{vnd(l.poPrice)}</td>
                            <td className="text-right tabular-nums">{vnd(l.invPrice)}</td>
                            <td className="pl-3 text-destructive">{l.flags.map((f) => FLAG_VI[f] ?? f).join(', ')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-muted-foreground">Ngưỡng: giá {i.matchDetail.tolerance.priceBp / 100}%, số lượng {i.matchDetail.tolerance.qtyBp / 100}%, tiền hàng {vnd(i.matchDetail.tolerance.amountVnd)}. Giá trị nhận kho theo giá PO {vnd(i.matchDetail.expectedNet)}.</p>
                </>
              )}
              {i.matchStatus === 'VARIANCE_APPROVED' && <p className="text-xs">Duyệt bởi {i.varianceApprovedBy} lúc {fmtDateTime(i.varianceApprovedAt)}: {i.varianceReason}</p>}
              {i.matchStatus === 'VARIANCE' && (isManager ? <ApproveVarianceButton id={i.id} self={i.createdBy === me.username} /> : <p className="text-xs text-muted-foreground">Chờ quản lý duyệt chênh lệch trước khi trả tiền.</p>)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
