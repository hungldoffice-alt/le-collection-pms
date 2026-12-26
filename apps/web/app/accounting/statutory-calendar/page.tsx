import Link from 'next/link';
import { fmtDate, fmtDateTime, fmtMonth } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { KIND } from '@/app/licenses/kinds';
import { AckAlert, ObligationActions, ProfileForm, RunButton } from './client';
import { ui } from '@/lib/ui';

type StAlert = { id: string; stage: number; daysLeft: number; createdAt: string; ackAt: string | null; ackBy: string | null };
type Obligation = {
  id: string; entityKey: string; entity: string; kind: string; label: string; period: string; periodLabel: string;
  dueDate: string; legalDueDate: string; dueChangeReason: string | null; daysLeft: number;
  status: 'OPEN' | 'COMPLETED' | 'NOT_APPLICABLE'; receiptRef: string | null; note: string | null; completedAt: string | null; completedBy: string | null;
  alerts: StAlert[];
};
type Permit = { id: string; propertyId: string; property: string; kind: string; name: string; docNumber: string | null; expiryDate: string; daysLeft: number };
type Calendar = { from: string; to: string; today: string; entities: { entityKey: string; name: string; taxCode: string | null }[]; obligations: Obligation[]; permits: Permit[]; missingPermits: { propertyId: string; property: string; kind: string }[] };
type ProfileRow = { entityKey: string; name: string; taxCode: string | null; saved: boolean; profile: { vatPeriod: string; pitPeriod: string; fctEnabled: boolean; siEnabled: boolean; fiscalYearEndMonth: number; citRateBp?: number | null } };

function DueBadge({ o }: { o: Pick<Obligation, 'status' | 'daysLeft'> }) {
  if (o.status === 'COMPLETED') return <Badge variant="success">Đã nộp</Badge>;
  if (o.status === 'NOT_APPLICABLE') return <Badge variant="secondary">Không phát sinh</Badge>;
  if (o.daysLeft < 0) return <Badge variant="destructive">Quá hạn {-o.daysLeft} ngày</Badge>;
  if (o.daysLeft === 0) return <Badge variant="destructive">Hạn hôm nay</Badge>;
  if (o.daysLeft <= 3) return <Badge variant="warning">Còn {o.daysLeft} ngày</Badge>;
  return <Badge variant="outline">Còn {o.daysLeft} ngày</Badge>;
}

/**
 * Phase 129: lịch nghĩa vụ thuế, BHXH, báo cáo tài chính theo pháp nhân. Hạn đã dời khi rơi vào thứ Bảy, Chủ nhật, ngày lễ.
 * Kế toán đóng từng kỳ bằng số biên nhận (hoặc ghi lý do không phát sinh); giấy phép bắt buộc của cơ sở hiện chung một chỗ.
 */
export default async function StatutoryCalendarPage(props0: { searchParams: Promise<{ all?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  if (!props.some((p) => hasPermAt(me, 'TAX.CALENDAR', p.id))) return <EmptyState title="Cần quyền lịch nghĩa vụ thuế (kế toán, quản lý)" />;
  let cal: Calendar, profiles: ProfileRow[];
  try {
    [cal, profiles] = await Promise.all([api<Calendar>('/statutory/calendar'), api<ProfileRow[]>('/statutory/profiles')]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được lịch nghĩa vụ.'}</Alert>;
  }
  const showAll = searchParams.all === '1';
  const rows = showAll ? cal.obligations : cal.obligations.filter((o) => o.status === 'OPEN');
  const openAlerts = cal.obligations.flatMap((o) => o.alerts.filter((a) => !a.ackAt).slice(0, 1).map((a) => ({ a, o })));
  const months = [...new Set(rows.map((o) => o.dueDate.slice(0, 7)))];
  const multi = cal.entities.length > 1;

  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader
        title="Lịch nộp thuế, BHXH"
        description={`Hạn nộp tờ khai, nộp tiền, báo cáo tài chính theo từng pháp nhân, từ ${fmtDate(cal.from)} đến ${fmtDate(cal.to)}. Hạn rơi vào thứ Bảy, Chủ nhật hoặc ngày lễ đã được dời sang ngày làm việc kế tiếp. Máy nhắc trước 30, 15, 3 ngày và đúng ngày hạn.`}
        actions={<RunButton />}
      />

      {openAlerts.length > 0 && (
        <section className="space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
          <h2 className="text-sm font-semibold">Nhắc hạn chưa xem ({openAlerts.length})</h2>
          <ul className="space-y-1 text-sm">
            {openAlerts.map(({ a, o }) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2">
                <DueBadge o={o} />
                <span>{o.label} {o.periodLabel}{multi && ` · ${o.entity}`}, hạn {fmtDate(o.dueDate)}</span>
                <AckAlert id={a.id} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {cal.missingPermits.length > 0 && (
        <Alert variant="warning">
          Chưa khai báo giấy phép bắt buộc: {cal.missingPermits.map((m) => `${KIND[m.kind] ?? m.kind} (${m.property})`).join(', ')}. Nhập ở <Link className="underline" href="/licenses">Giấy phép, tài sản số</Link> để máy nhắc gia hạn.
        </Alert>
      )}

      <nav aria-label="Lọc lịch" className="flex gap-2 text-sm">
        <Link className={cn('rounded-full border px-3 py-1', !showAll ? 'border-brand bg-brand text-brand-fg' : 'border-border')} href="/accounting/statutory-calendar">Kỳ đang mở</Link>
        <Link className={cn('rounded-full border px-3 py-1', showAll ? 'border-brand bg-brand text-brand-fg' : 'border-border')} href="/accounting/statutory-calendar?all=1">Cả kỳ đã đóng</Link>
      </nav>

      {rows.length === 0 ? <EmptyState title={showAll ? 'Chưa có kỳ nghĩa vụ trong khoảng này' : 'Không còn kỳ nào đang mở'} /> : months.map((m) => (
        <section key={m} className="space-y-1">
          <h2 className="text-sm font-semibold text-muted-foreground">Hạn trong tháng {fmtMonth(m)}</h2>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="w-28 py-1">Hạn</th><th>Nghĩa vụ</th>{multi && <th>Pháp nhân</th>}<th>Tình trạng</th><th className="w-[22rem]"><span className="sr-only">Thao tác</span></th></tr>
            </thead>
            <tbody>
              {rows.filter((o) => o.dueDate.startsWith(m)).map((o) => (
                <tr key={o.id} className="border-t border-border align-top">
                  <td className="py-1.5 tabular-nums">
                    {fmtDate(o.dueDate)}
                    {o.dueDate !== o.legalDueDate && <div className="text-xs text-muted-foreground" title={o.dueChangeReason ?? undefined}>Luật: {fmtDate(o.legalDueDate)}</div>}
                  </td>
                  <td className="py-1.5">
                    <div>{o.label}</div>
                    <div className="text-xs text-muted-foreground">{o.periodLabel}</div>
                  </td>
                  {multi && <td className="py-1.5">{o.entity}</td>}
                  <td className="py-1.5">
                    <DueBadge o={o} />
                    {o.status !== 'OPEN' && (
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {o.receiptRef ? `Biên nhận ${o.receiptRef}` : o.note} · {o.completedBy} {fmtDateTime(o.completedAt)}
                      </div>
                    )}
                  </td>
                  <td className="py-1.5">{o.status === 'OPEN' && <ObligationActions id={o.id} dueDate={o.dueDate} />}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      ))}

      <section className="space-y-2">
        <h2 className="font-semibold">Giấy phép bắt buộc sắp hết hạn</h2>
        <p className="text-sm text-muted-foreground">An ninh trật tự, PCCC, an toàn thực phẩm, công bố hợp quy nước đóng chai. Nhắc trước 60, 30, 15, 7, 3 ngày; gia hạn ở trang Giấy phép (cần số văn bản mới).</p>
        {cal.permits.length === 0 ? <p className={ui.empty}>Không có giấy phép nào hết hạn trong khoảng này.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Cơ sở</th><th>Loại</th><th>Giấy phép</th><th>Hết hạn</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {cal.permits.map((d) => (
                <tr key={d.id} className="border-t border-border">
                  <td className="py-1.5">{d.property}</td>
                  <td>{KIND[d.kind] ?? d.kind}</td>
                  <td>{d.name}{d.docNumber && <span className="text-xs text-muted-foreground"> · số {d.docNumber}</span>}</td>
                  <td className="tabular-nums">{fmtDate(d.expiryDate)}</td>
                  <td><DueBadge o={{ status: 'OPEN', daysLeft: d.daysLeft }} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <Link className={`${ui.link} -ml-2`} href="/licenses">Mở Giấy phép, tài sản số</Link>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Hồ sơ kê khai theo pháp nhân</h2>
        <p className="text-sm text-muted-foreground">Kỳ khai GTGT, TNCN theo tháng hay quý do doanh thu năm trước quyết định. Lưu lại thì máy sinh ngay các kỳ trong 100 ngày tới; kỳ đã sinh không đổi theo hồ sơ mới.</p>
        {profiles.map((p) => (
          <div key={p.entityKey} className="space-y-2 rounded-lg border border-border p-3">
            <div className="text-sm font-medium">{p.name}{p.taxCode && <span className="font-normal text-muted-foreground"> · MST {p.taxCode}</span>}{!p.saved && <Badge className="ml-2" variant="warning">Đang dùng mặc định</Badge>}</div>
            <ProfileForm entityKey={p.entityKey} profile={p.profile} />
          </div>
        ))}
      </section>
    </div>
  );
}
