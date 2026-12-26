import type { Metadata } from 'next';
import { fmtDate, SPA_TIP_METHOD_LABEL } from '@lc/shared';
import { vnd } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { PrintDocument } from '@/components/pms/print-document';
import { ISO, payable, type Statement } from '../types';
import { EmptyState } from '@/components/pms/layout';
import { ui } from '@/lib/ui';

export const metadata: Metadata = { title: 'Bảng kê hoa hồng và tip spa · Le Collection', robots: { index: false, follow: false } };

/** Phase 125: bản in bảng kê hoa hồng và tip để kỹ thuật viên ký nhận. Không có tên khách. */
export default async function SpaStatementPrint(
  props: { searchParams: Promise<{ property?: string; from?: string; to?: string; therapistId?: string }> }
) {
  const searchParams = await props.searchParams;
  const pid = searchParams.property ?? '';
  const from = searchParams.from ?? '';
  const to = searchParams.to ?? '';
  const tid = searchParams.therapistId && /^[0-9a-f-]{36}$/i.test(searchParams.therapistId) ? searchParams.therapistId : '';
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(pid) || !ISO.test(from) || !ISO.test(to)) return <EmptyState heading title="Chưa chọn cơ sở hoặc khoảng ngày để in" description="Mở bản in từ trang Bảng kê hoa hồng, tip spa." action={<a href="/spa/statement" className={ui.ghost}>Về bảng kê</a>} />;
  let st: Statement;
  try {
    st = await api<Statement>(`/properties/${pid}/spa/therapist-statement?from=${from}&to=${to}${tid ? `&therapistId=${tid}` : ''}`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? 'Tài khoản của bạn chưa được cấp quyền in bảng kê này. Việc này dành cho quản lý và kế toán.' : e instanceof ApiError ? e.message : 'Không tải được bảng kê.'}</Alert>;
  }
  return (
    <PrintDocument
      propertyId={pid}
      title="Bảng kê hoa hồng và tip kỹ thuật viên spa"
      date={new Date()}
      meta={<span>Từ {fmtDate(from)} đến {fmtDate(to)}</span>}
      signatures={['Người lập', 'Kế toán', 'Quản lý spa']}
      note={<>Hoa hồng tính trên giá khách trả của lịch đã hoàn tất và đã thu đủ tiền (hoặc đã ghi vào phòng khách đang ở). Tip là tiền khách đưa cho kỹ thuật viên, không phải doanh thu spa. Lịch ghi &quot;chờ thu&quot; chưa có hoa hồng.</>}
    >
      {st.therapists.map((t) => (
        <section key={t.therapistId} className="mb-4 break-inside-avoid">
          <h2 className="mb-1 text-sm font-semibold">{t.therapist}</h2>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-y text-left"><th className="py-1 pr-1">Ngày</th><th className="pr-1">Giờ</th><th className="pr-1">Dịch vụ</th><th className="pr-1 text-right">Giá khách trả</th><th className="pr-1 text-right">Tỷ lệ</th><th className="pr-1 text-right">Hoa hồng</th><th className="pr-1 text-right">Tip</th><th>Ghi chú</th></tr>
            </thead>
            <tbody>
              {t.lines.map((l) => (
                <tr key={l.id} className="border-b align-top">
                  <td className="py-1 pr-1 tabular-nums">{fmtDate(l.date)}</td>
                  <td className="pr-1 tabular-nums">{l.start}–{l.end}</td>
                  <td className="pr-1">{l.service}</td>
                  <td className="pr-1 text-right tabular-nums">{vnd(l.price)}</td>
                  <td className="pr-1 text-right tabular-nums">{l.commissionBp === null ? '' : `${l.commissionBp / 100}%`}</td>
                  <td className="pr-1 text-right tabular-nums">{l.commission === null ? 'chờ thu' : vnd(l.commission)}</td>
                  <td className="pr-1 text-right tabular-nums">{l.tip === '0' ? '' : vnd(l.tip)}</td>
                  <td>{[l.couple && 'Đôi', l.requested && 'Khách yêu cầu', l.tipMethod && l.tip !== '0' && SPA_TIP_METHOD_LABEL[l.tipMethod]].filter(Boolean).join(' · ')}</td>
                </tr>
              ))}
              <tr className="border-b font-semibold">
                <td className="py-1 pr-1" colSpan={3}>Cộng {t.count} lịch</td>
                <td className="pr-1 text-right tabular-nums">{vnd(t.base)}</td>
                <td />
                <td className="pr-1 text-right tabular-nums">{vnd(t.commission)}</td>
                <td className="pr-1 text-right tabular-nums">{vnd(t.tips)}</td>
                <td>Phải trả {vnd(payable(t))} ₫</td>
              </tr>
            </tbody>
          </table>
        </section>
      ))}
      <p className="text-sm font-semibold">Tổng cộng {st.totals.count} lịch · hoa hồng {vnd(st.totals.commission)} ₫ · tip {vnd(st.totals.tips)} ₫ · phải trả {vnd(st.totals.payable)} ₫</p>
    </PrintDocument>
  );
}
