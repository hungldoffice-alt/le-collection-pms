import type { Metadata } from 'next';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { PrintDocument } from '@/components/pms/print-document';
import { fmtDate } from '@lc/shared';
import { LossDetail, LossTotals } from '../report-view';
import { reportQuery, type LossReport } from '../types';
import { EmptyState } from '@/components/pms/layout';
import { ui } from '@/lib/ui';

export const metadata: Metadata = { title: 'Báo cáo thiệt hại gián đoạn · Le Collection', robots: { index: false, follow: false } };
const PID = /^[A-Z0-9_]{2,40}$/;

/** Phase 120: bản in báo cáo thiệt hại gián đoạn kinh doanh (gửi bảo hiểm / chủ đầu tư), có ô ký */
export default async function BusinessInterruptionPrint(
  props: { searchParams: Promise<{ p?: string; ev?: string; from?: string; to?: string }> }
) {
  const searchParams = await props.searchParams;
  const pid = searchParams.p ?? '';
  if (!PID.test(pid)) return <EmptyState heading title="Chưa chọn cơ sở để in" description="Mở bản in từ trang Gián đoạn kinh doanh, sau khi chọn cơ sở." action={<a href="/business-interruption" className={ui.ghost}>Về trang Gián đoạn kinh doanh</a>} />;
  const q = reportQuery(searchParams, new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10));
  let r: LossReport;
  try {
    r = await api<LossReport>(`/properties/${pid}/business-interruption?${q.qs}`);
  } catch (err) {
    return <Alert variant="destructive">{err instanceof ApiError && err.status === 403 ? 'Tài khoản của bạn chưa được cấp quyền in báo cáo này. Việc này dành cho kế toán và quản lý.' : err instanceof ApiError ? err.message : 'Không tải được báo cáo.'}</Alert>;
  }
  const ev = r.eventId ? r.events.find((e) => e.id === r.eventId) : null;
  return (
    <PrintDocument
      propertyId={pid}
      title="Báo cáo thiệt hại gián đoạn kinh doanh"
      titleEn="Business interruption loss report"
      date={new Date()}
      meta={<>{ev ? `Sự kiện: ${ev.title} · ` : ''}Kỳ {fmtDate(r.from)} – {fmtDate(r.to)} ({r.days} ngày) · Mức điện / nước bình thường tính theo {r.baselineDays} ngày trước kỳ</>}
      signatures={['Người lập', 'Kế toán trưởng', 'Giám đốc cơ sở']}
      note="Cột 'Có bản tin xác minh' chỉ gồm sự kiện bất khả kháng có ít nhất một bản tin chính thức đã được quản lý khác người ghi xác minh. Doanh thu phòng mất = giá phòng × số đêm của đặt phòng huỷ / không đến được miễn phí do bất khả kháng."
    >
      <LossTotals r={r} />
      <LossDetail r={r} />
    </PrintDocument>
  );
}
