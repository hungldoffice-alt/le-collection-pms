import { AdminCode } from '@/components/pms/access';
import { AddSheet } from '@/components/pms/add-sheet';
import Link from 'next/link';
import type { Property, ReportDef, ReportSchedule } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PageHeader } from '@/components/pms/layout';
import { ui } from '@/lib/ui';
import { ScheduleForm, ScheduleList } from './schedules-client';

/** Báo cáo gửi email định kỳ do mỗi người tự đặt (học từ ASTA) */
export default async function SchedulesPage(props0: { searchParams: Promise<{ key?: string; propertyId?: string }> }) {
  const sp = await props0.searchParams;
  const [defs, props, list, mail] = await Promise.all([
    api<ReportDef[]>('/reports').catch(() => [] as ReportDef[]),
    api<Property[]>('/properties').catch(() => [] as Property[]),
    api<ReportSchedule[]>('/me/report-schedules').catch(() => [] as ReportSchedule[]),
    api<{ configured: boolean }>('/reports/email/status').catch(() => null),
  ]);
  const names = Object.fromEntries(props.map((p) => [p.id, p.name]));
  // Form đặt lịch nằm trong ngăn bên (rà giao diện 26/12, C3). Tới từ một báo cáo (?key=…) thì ngăn mở sẵn với báo cáo đó.
  const add = (
    <AddSheet label="Đặt lịch mới" variant="primary" defaultOpen={!!sp.key} description="Chọn báo cáo, kỳ số liệu, giờ gửi và email nhận.">
      <ScheduleForm defs={defs} props={props.map((p) => ({ id: p.id, name: p.name }))} initialKey={sp.key} initialProperty={sp.propertyId} />
    </AddSheet>
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Gửi báo cáo định kỳ"
        description="Tự đặt lịch nhận báo cáo qua email: hằng ngày, hằng tuần hoặc hằng tháng, kèm file Excel. Báo cáo chạy theo quyền của anh/chị tại thời điểm gửi."
        actions={<Link href="/reports" className={ui.ghost}>Về trung tâm báo cáo</Link>}
        add={list.length ? add : undefined}
      />
      {mail && !mail.configured && (
        <p className="rounded-xl border border-brand-secondary/40 bg-brand-secondary/10 p-3 text-sm">Máy chủ chưa bật gửi email. Lịch vẫn lưu được và sẽ gửi khi quản trị hệ thống bật email.<AdminCode>SMTP_URL</AdminCode></p>
      )}
      <ScheduleList items={list} names={names} emptyAction={add} />
    </div>
  );
}
