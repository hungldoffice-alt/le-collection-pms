import Link from 'next/link';
import type { Me, StockDocDetail } from '@/lib/api';
import { api, apiOr404 } from '@/lib/server-api';
import { Money, PageHeader } from '@/components/pms/layout';
import { StatusBadge } from '@/components/pms/status';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { CancelDocButton } from '../../inventory-client';
import { DOC_VI } from '../../labels';

const qty = (s: string | null) => (s === null ? '' : Number(s).toLocaleString('vi-VN', { maximumFractionDigits: 4 }));
const PAY_VI: Record<string, string> = { SUPPLIER: 'Ghi công nợ nhà cung cấp (331)', CASH: 'Tiền mặt (1111)', BANK: 'Chuyển khoản (1121)' };

/** Chi tiết phiếu kho, kèm số chứng từ sổ cái */
export default async function StockDocPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const [d, me] = await Promise.all([apiOr404<StockDocDetail>(`/stock-docs/${params.id}`), api<Me>('/auth/me')]);
  const canCancel = d.status === 'POSTED' && me.roles.some((r) => r.role === 'ADMIN' || (['ACCOUNTANT', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === d.propertyId)));
  const count = d.type === 'COUNT';
  return (
    <div className="space-y-4">
      <Link href="/inventory?tab=docs" className="text-sm text-muted-foreground hover:text-foreground">← Phiếu kho</Link>
      <PageHeader title={`${DOC_VI[d.type]} ${d.docNo}`} description={d.description} meta={<StatusBadge status={d.status} />} actions={canCancel ? <CancelDocButton id={d.id} docNo={d.docNo} /> : undefined} />
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <div><dt className="text-muted-foreground">Ngày phiếu</dt><dd>{dmy(d.docDate)}</dd></div>
        <div><dt className="text-muted-foreground">{d.type === 'TRANSFER' ? 'Kho xuất → kho nhận' : 'Kho'}</dt><dd>{d.warehouse?.name} ({d.warehouse?.code}){d.toWarehouse ? ` → ${d.toWarehouse.name} (${d.toWarehouse.code})` : ''}</dd></div>
        <div><dt className="text-muted-foreground">Chứng từ sổ cái</dt><dd className="font-mono text-xs">{d.voucherNo ?? 'Không phát sinh (chuyển trong cùng cơ sở hoặc không chênh lệch)'}{d.cancelVoucherNo ? ` · đảo ${d.cancelVoucherNo}` : ''}</dd></div>
        {d.supplier && <div><dt className="text-muted-foreground">Nhà cung cấp</dt><dd>{d.supplier.name}{d.supplier.taxCode ? ` · MST ${d.supplier.taxCode}` : ''}</dd></div>}
        {d.payMethod && <div><dt className="text-muted-foreground">Thanh toán</dt><dd>{PAY_VI[d.payMethod] ?? d.payMethod}</dd></div>}
        {d.invoiceNo && <div><dt className="text-muted-foreground">Hoá đơn</dt><dd>{d.invoiceSerial} số {d.invoiceNo}, ngày {dmy(d.invoiceDate!)}</dd></div>}
        {d.purchaseOrder && <div><dt className="text-muted-foreground">Theo đơn mua</dt><dd>{d.purchaseOrder.orderNo}</dd></div>}
        {d.expenseAccount && <div><dt className="text-muted-foreground">TK chi phí</dt><dd>{d.expenseAccount}</dd></div>}
        <div><dt className="text-muted-foreground">Người lập</dt><dd>{d.createdBy}</dd></div>
        {d.cancelReason && <div className="sm:col-span-3"><dt className="text-muted-foreground">Lý do huỷ</dt><dd>{d.cancelReason}</dd></div>}
      </dl>
      <Table>
        <TableHeader>
          <TableRow>
            {/* Dưới 1024px cột tên giữ ít nhất 11rem: bảng cuộn ngang, không bóp tên hàng còn mỗi dòng một chữ */}
            <TableHead>#</TableHead><TableHead className="max-lg:min-w-[11rem]">Mặt hàng</TableHead>
            {count && <><TableHead className="text-right">Sổ sách</TableHead><TableHead className="text-right">Thực tế</TableHead></>}
            <TableHead className="text-right">{count ? 'Chênh lệch' : 'Số lượng'}</TableHead><TableHead className="text-right">Đơn giá</TableHead><TableHead className="text-right">Thành tiền</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {d.lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell>{l.lineNo}</TableCell>
              <TableCell>{l.item.name} <span className="whitespace-nowrap text-xs text-muted-foreground">{l.item.code}</span></TableCell>
              {count && <><TableCell className="text-right tabular-nums">{qty(l.systemQty)}</TableCell><TableCell className="text-right tabular-nums">{qty(l.countedQty)}</TableCell></>}
              <TableCell className="whitespace-nowrap text-right tabular-nums">{qty(l.qty)} {l.item.unit}</TableCell>
              <TableCell className="text-right"><Money value={l.unitCost} /></TableCell>
              <TableCell className="text-right"><Money value={l.amount} accounting /></TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow><TableCell colSpan={count ? 6 : 4}>{count ? 'Thừa trừ thiếu' : 'Tiền hàng'}</TableCell><TableCell className="text-right"><Money value={d.net} accounting /></TableCell></TableRow>
          {d.type === 'RECEIPT' && BigInt(d.vat) > 0n && <TableRow><TableCell colSpan={4}>Thuế GTGT {d.vatRateBp! / 100}%</TableCell><TableCell className="text-right"><Money value={d.vat} /></TableCell></TableRow>}
          {d.type === 'RECEIPT' && BigInt(d.vat) > 0n && <TableRow><TableCell colSpan={4}>Tổng thanh toán</TableCell><TableCell className="text-right"><Money value={BigInt(d.net) + BigInt(d.vat)} /></TableCell></TableRow>}
        </TableFooter>
      </Table>
    </div>
  );
}
