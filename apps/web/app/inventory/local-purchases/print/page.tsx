import type { Metadata } from 'next';
import { fmtDate } from '@lc/shared';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { PrintDocument } from '@/components/pms/print-document';
import { vndWords } from '../../../invoice/[code]/words';
import { MONTH, qtyVn, vnd, type TndnReport } from '../types';
import { EmptyState } from '@/components/pms/layout';
import { ui } from '@/lib/ui';

export const metadata: Metadata = { title: 'Bảng kê 02/TNDN · Le Collection', robots: { index: false, follow: false } };
const ORG = /^(default|[0-9a-f-]{36})$/i;

/**
 * Phase 122: Bảng kê thu mua hàng hoá, dịch vụ mua vào không có hoá đơn (Mẫu 02/TNDN, Thông tư 20/2026/TT-BTC).
 * Người lập và người đại diện theo pháp luật ký; bảng kê in đủ số căn cước người bán (lần xem đã ghi nhật ký).
 */
export default async function TndnPrint(props: { searchParams: Promise<{ month?: string; org?: string }> }) {
  const searchParams = await props.searchParams;
  const month = searchParams.month ?? '';
  const org = searchParams.org ?? 'default';
  if (!MONTH.test(month) || !ORG.test(org)) return <EmptyState heading title="Chưa chọn tháng hoặc pháp nhân để in" description="Mở bảng kê 01/TNDN từ trang Mua hàng không hoá đơn, sau khi chọn tháng và pháp nhân." action={<a href="/inventory/local-purchases" className={ui.ghost}>Về trang Mua hàng không hoá đơn</a>} />;
  let r: TndnReport;
  try {
    r = await api<TndnReport>(`/local-purchases/tndn?month=${month}&org=${org}`);
  } catch (err) {
    return <Alert variant="destructive">{err instanceof ApiError && err.status === 403 ? 'Tài khoản của bạn chưa được cấp quyền in bảng kê này. Việc này dành cho kế toán và quản lý.' : err instanceof ApiError ? err.message : 'Không tải được bảng kê.'}</Alert>;
  }
  const [y, m] = month.split('-');
  return (
    <PrintDocument
      propertyId={r.firstPropertyId}
      title="Bảng kê thu mua hàng hoá, dịch vụ mua vào không có hoá đơn"
      date={new Date()}
      meta={
        <span className="block space-y-0.5 text-left">
          <span className="block font-medium">Mẫu số 02/TNDN</span>
          <span className="block">Tháng {m} năm {y}</span>
          <span className="block">Tên doanh nghiệp: {r.entity.name} · Mã số thuế: {r.entity.taxCode || '—'}</span>
          <span className="block">Địa chỉ: {r.entity.address || '—'}{r.entity.phone ? ` · Điện thoại: ${r.entity.phone}` : ''}</span>
          <span className="block">Địa chỉ nơi tổ chức thu mua: {r.purchasePlaces.join('; ') || '—'}</span>
          <span className="block">Người phụ trách thu mua: {r.buyers.join('; ') || '—'}</span>
        </span>
      }
      signatures={['Người lập bảng kê', 'Người đại diện theo pháp luật']}
      note={<>Ngày thu mua {fmtDate(r.from)} – {fmtDate(r.to)}. Mua của cùng người bán trong ngày từ {vnd(r.threshold)} đ trả tiền mặt không được trừ khi tính thuế TNDN{r.nonDeductible !== '0' ? `: ${vnd(r.nonDeductible)} đ` : ''}. Người lập bảng kê chịu trách nhiệm về tính chính xác, trung thực của nội dung trên bảng kê.</>}
    >
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-y text-left">
            <th className="py-1 pr-1">STT</th><th className="pr-1">Ngày mua</th><th className="pr-1">Người bán</th><th className="pr-1">Địa chỉ</th><th className="pr-1">Số căn cước</th><th className="pr-1">Tên hàng</th>
            <th className="pr-1 text-right">Số lượng</th><th className="pr-1 text-right">Đơn giá</th><th className="pr-1 text-right">Thành tiền</th><th>Ghi chú</th>
          </tr>
        </thead>
        <tbody>
          {r.lines.map((l, i) => (
            <tr key={`${l.purchaseNo}-${i}`} className="border-b align-top">
              <td className="py-1 pr-1 tabular-nums">{i + 1}</td>
              <td className="pr-1 tabular-nums">{fmtDate(l.purchaseDate)}</td>
              <td className="pr-1">{l.sellerName}{l.sellerPhone ? <span className="block">{l.sellerPhone}</span> : null}</td>
              <td className="pr-1">{l.sellerAddress}</td>
              <td className="pr-1 tabular-nums">{l.sellerIdNumber}</td>
              <td className="pr-1">{l.itemName} ({l.unit})</td>
              <td className="pr-1 text-right tabular-nums">{qtyVn(l.qty)}</td>
              <td className="pr-1 text-right tabular-nums">{vnd(l.unitPrice)}</td>
              <td className="pr-1 text-right tabular-nums">{vnd(l.amount)}</td>
              <td>{l.note}</td>
            </tr>
          ))}
          {r.lines.length === 0 && <tr><td colSpan={10} className="py-3 text-center">Không có lần mua nào trong tháng.</td></tr>}
        </tbody>
        <tfoot>
          <tr className="border-b font-semibold"><td colSpan={8} className="py-1 text-right">Tổng giá trị hàng hoá, dịch vụ mua vào</td><td className="pr-1 text-right tabular-nums">{vnd(r.total)}</td><td /></tr>
        </tfoot>
      </table>
      <p className="text-sm">Tổng giá trị (viết bằng chữ): {vndWords(r.total)}</p>
    </PrintDocument>
  );
}
