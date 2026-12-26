import { AddSheet } from '@/components/pms/add-sheet';
import { fmtDateTime, MAINTENANCE_PHASE_LABEL, type MaintenancePhase } from '@lc/shared';
import type { Me } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ScheduleForm, WindowActions } from './client';
import { NoAccess } from '@/components/pms/no-access';

type Win = {
  id: string; startsAt: string; endsAt: string; message: string; urgent: boolean; urgentReason: string | null; createdBy: string; createdAt: string;
  announcedAt: string | null; extendedCount: number; endedAt: string | null; endedBy: string | null; cancelledAt: string | null; cancelledBy: string | null; cancelReason: string | null; phase: MaintenancePhase;
};
type Status = { now: string; readOnly: boolean; noticeMinutes: number };

const VARIANT: Record<MaintenancePhase, 'info' | 'warning' | 'destructive' | 'secondary' | 'outline'> = { SCHEDULED: 'info', COUNTDOWN: 'warning', ACTIVE: 'destructive', ENDED: 'secondary', CANCELLED: 'outline' };
const mins = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 60_000);

/** Phase 145: lịch bảo trì. Báo trước 30 phút trên mọi phiên; trong giờ bảo trì hệ thống chỉ cho xem. */
export default async function MaintenancePage() {
  const me = await api<Me>('/auth/me');
  const admin = me.roles.some((r) => r.role === 'ADMIN');
  const chain = me.roles.some((r) => r.propertyId === null);
  if (!admin && !(chain && hasPermAt(me, 'SYS.MAINTENANCE', null))) return <NoAccess what="lên lịch bảo trì hệ thống" who="quản trị hệ thống và tài khoản cấp chuỗi" code="SYS.MAINTENANCE" />;
  let list: Win[];
  let st: Status;
  try {
    [list, st] = await Promise.all([api<Win[]>('/system/maintenance'), api<Status>('/system/maintenance/status')]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được lịch bảo trì.'}</Alert>;
  }
  const vn = new Date(Date.parse(st.now) + 7 * 3600_000 + 45 * 60_000);
  const today = vn.toISOString().slice(0, 10);
  const time = `${vn.toISOString().slice(11, 13)}:${String(Math.ceil(vn.getUTCMinutes() / 15) * 15 % 60).padStart(2, '0')}`;
  const open = list.filter((w) => ['SCHEDULED', 'COUNTDOWN', 'ACTIVE'].includes(w.phase));
  const past = list.filter((w) => !open.includes(w));
  const row = (w: Win) => (
    <li key={w.id} className="flex flex-wrap items-start justify-between gap-3 border-t border-border py-3 first:border-t-0">
      <div className="space-y-0.5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={VARIANT[w.phase]}>{MAINTENANCE_PHASE_LABEL[w.phase]}</Badge>
          {w.urgent && <Badge variant="destructive">Khẩn cấp</Badge>}
          <span className="font-medium tabular-nums">{fmtDateTime(w.startsAt)} – {fmtDateTime(w.endedAt ?? w.endsAt)}</span>
          <span className="text-xs text-muted-foreground">({mins(w.startsAt, w.endedAt ?? w.endsAt)} phút{w.extendedCount ? `, gia hạn ${w.extendedCount} lần` : ''})</span>
        </div>
        <p>{w.message}</p>
        <p className="text-xs text-muted-foreground">
          {w.createdBy} lên lịch {fmtDateTime(w.createdAt)}{w.urgentReason ? `. Lý do khẩn cấp: ${w.urgentReason}` : ''}{w.announcedAt ? `. Đã báo đếm ngược ${fmtDateTime(w.announcedAt)}` : ''}
          {w.endedBy ? `. ${w.endedBy} kết thúc ${fmtDateTime(w.endedAt!)}` : ''}{w.cancelledBy ? `. ${w.cancelledBy} huỷ: ${w.cancelReason}` : ''}
        </p>
      </div>
      {open.includes(w) && <WindowActions id={w.id} phase={w.phase} label={`${fmtDateTime(w.startsAt)}: ${w.message}`} />}
    </li>
  );
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Lịch bảo trì hệ thống" description={`Báo trước ${st.noticeMinutes} phút trên màn hình mọi người đang dùng. Trong giờ bảo trì chỉ xem được (sơ đồ phòng, danh sách khách đang ở, liên hệ khẩn cấp); thao tác lưu trả lỗi "đang bảo trì". Việc chạy nền (night audit tự động, đồng bộ) vẫn chạy: nên chọn giờ ngoài giờ chốt ngày.`} />
      {st.readOnly && <Alert variant="destructive">Hệ thống đang bảo trì: mọi người chỉ xem được. Bấm "Kết thúc bảo trì" khi xong.</Alert>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="font-semibold">Sắp tới và đang diễn ra</h2>
          {open.length ? <ul>{open.map(row)}</ul> : <p className="py-3 text-sm text-muted-foreground">Chưa có lịch bảo trì nào.</p>}
          {past.length > 0 && (
            <>
              <h2 className="mt-4 font-semibold">Đã qua</h2>
              <ul>{past.map(row)}</ul>
            </>
          )}
        </section>
        <AddSheet label="Đặt lịch bảo trì"><ScheduleForm today={today} defaultTime={time} noticeMinutes={st.noticeMinutes} /></AddSheet>
      </div>
    </div>
  );
}
