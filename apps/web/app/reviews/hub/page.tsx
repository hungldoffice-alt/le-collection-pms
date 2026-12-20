import Link from 'next/link';
import { fmtDate, fmtDateTime, RECOVERY_STATUS_LABEL, REPUTATION_TOPIC_LABEL, type RecoveryStatus, type ReputationTopic } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { MergedTabs } from '@/components/pms/merged-tabs';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ImportReviews, RecoveryActions, TagEditor } from './client';

type Hub = {
  days: number; total: number; avg: number | null; low: number;
  bySource: { source: string; label: string; count: number; avg: number | null; low: number }[];
  byTopic: { topic: ReputationTopic; count: number; avg: number | null; low: number }[];
  queue: {
    id: string; source: string; sourceLabel: string; rating: number; ratingRaw: string | null; ratingScale: number | null; title: string | null; body: string; reviewerName: string | null; reviewedAt: string; topics: ReputationTopic[];
    recoveryStatus: RecoveryStatus; recoveryDueAt: string | null; recoveryEscalatedAt: string | null; overdue: boolean; outreachAt: string | null; outreachBy: string | null; outreachChannel: string | null; outreachNote: string | null;
    resolvedAt: string | null; resolvedBy: string | null; resolutionNote: string | null;
    reservation: { code: string; checkIn: string; checkOut: string; guest: { fullName: string } } | null;
  }[];
  limits: { minutes: number; below5: number; below10: number };
};
type Chain = { propertyId: string; count: number; avg: number | null; open: number; overdue: number }[];
const STATUS_VARIANT: Record<RecoveryStatus, 'destructive' | 'warning' | 'success'> = { UNANSWERED: 'destructive', OUTREACH_SENT: 'warning', RESOLVED: 'success' };
const CHANNEL: Record<string, string> = { PHONE: 'gọi điện', ZALO: 'Zalo', EMAIL: 'email', IN_PERSON: 'gặp trực tiếp', OTA_MESSAGE: 'tin nhắn trên kênh', OTHER: 'khác' };
const score = (v: number | null) => (v === null ? '–' : v.toLocaleString('vi-VN', { maximumFractionDigits: 1 }));

/**
 * Phase 142: trung tâm danh tiếng. Đánh giá từ Google, OTA và khảo sát sau lưu trú gom theo chủ đề vận hành; điểm thấp mở việc
 * liên hệ khách trong 30 phút, gắn đặt phòng; quá hạn chưa liên hệ thì báo quản trị chuỗi.
 */
export default async function ReputationHubPage(props0: { searchParams: Promise<{ property?: string; days?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const ok = (pid: string | null) => me.roles.some((r) => ['ADMIN', 'MANAGER', 'SALES', 'FRONT_OFFICE', 'VIEWER'].includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => ok(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Chỉ kinh doanh, lễ tân, quản lý xem được trung tâm danh tiếng" />;
  const days = [30, 90, 365].includes(Number(searchParams.days)) ? Number(searchParams.days) : 30;
  const [hub, chain] = await Promise.all([api<Hub>(`/properties/${pid}/reputation-hub?days=${days}`), mine.length > 1 ? api<Chain>(`/reputation-hub?days=${days}`) : Promise.resolve([] as Chain)]);
  const canRecover = hasPermAt(me, 'SM.REVIEW.RECOVERY', pid);
  const canEdit = hasPermAt(me, 'SM.REVIEW', pid);
  const open = hub.queue.filter((q) => q.recoveryStatus !== 'RESOLVED');
  const overdue = open.filter((q) => q.overdue).length;
  const href = (p: string, d = days) => `/reviews/hub?property=${p}&days=${d}`;
  const name = (id: string) => props.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader
        title="Trung tâm danh tiếng"
        description={`Đánh giá Google, OTA và khảo sát sau lưu trú theo chủ đề. Điểm dưới ${score(hub.limits.below5)}/5 hoặc ${score(hub.limits.below10)}/10 báo quản lý ngay, cần liên hệ khách trong ${hub.limits.minutes} phút.`}
      />
      <MergedTabs me={me} group="reputation" active="/reviews/hub" property={pid} />
      <div className="flex flex-wrap items-center gap-3">
        {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => href(id)} />}
        <nav aria-label="Trang liên quan" className="ml-auto flex gap-3 text-sm">
          {[30, 90, 365].map((d) => <Link key={d} href={href(pid, d)} className={d === days ? 'font-semibold text-primary' : 'text-muted-foreground hover:text-foreground'}>{d === 365 ? '12 tháng' : `${d} ngày`}</Link>)}
          <Link href={`/reviews?property=${pid}`} className="text-muted-foreground underline underline-offset-4">Phản hồi đánh giá</Link>
        </nav>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Số đánh giá" value={hub.total} />
        <Stat label="Điểm trung bình (thang 5)" value={score(hub.avg)} />
        <Stat label="Đang chờ xử lý" value={open.length} />
        <Stat label="Quá hạn liên hệ" value={<span className={cn(overdue > 0 && 'text-destructive')}>{overdue}</span>} />
      </div>

      {chain.length > 1 && (
        <section className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Cơ sở</th><th className="px-3 py-2 text-right font-medium">Đánh giá</th><th className="px-3 py-2 text-right font-medium">Điểm TB</th><th className="px-3 py-2 text-right font-medium">Đang chờ xử lý</th><th className="px-3 py-2 text-right font-medium">Quá hạn</th></tr></thead>
            <tbody>
              {chain.map((c) => (
                <tr key={c.propertyId} className={cn('border-t', c.propertyId === pid && 'bg-muted/40')}>
                  <td className="px-3 py-2"><Link className="underline-offset-2 hover:underline" href={href(c.propertyId)}>{name(c.propertyId)}</Link></td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.count}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{score(c.avg)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.open}</td>
                  <td className={cn('px-3 py-2 text-right tabular-nums', c.overdue > 0 && 'text-destructive')}>{c.overdue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="overflow-x-auto rounded-xl border bg-card">
          <h2 className="px-3 pt-3 text-sm font-medium">Theo chủ đề vận hành</h2>
          <table className="mt-2 w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Chủ đề</th><th className="px-3 py-2 text-right font-medium">Nhắc tới</th><th className="px-3 py-2 text-right font-medium">Điểm TB</th><th className="px-3 py-2 text-right font-medium">Điểm thấp</th></tr></thead>
            <tbody>
              {hub.byTopic.map((t) => (
                <tr key={t.topic} className="border-t">
                  <td className="px-3 py-2">{REPUTATION_TOPIC_LABEL[t.topic]}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.count}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{score(t.avg)}</td>
                  <td className={cn('px-3 py-2 text-right tabular-nums', t.low > 0 && 'text-destructive')}>{t.low}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="overflow-x-auto rounded-xl border bg-card">
          <h2 className="px-3 pt-3 text-sm font-medium">Theo kênh</h2>
          {hub.bySource.length === 0 ? <p className="p-3 text-sm text-muted-foreground">Chưa có đánh giá trong khoảng này.</p> : (
            <table className="mt-2 w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Kênh</th><th className="px-3 py-2 text-right font-medium">Số đánh giá</th><th className="px-3 py-2 text-right font-medium">Điểm TB (thang 5)</th><th className="px-3 py-2 text-right font-medium">Điểm thấp</th></tr></thead>
              <tbody>
                {hub.bySource.map((s) => (
                  <tr key={s.source} className="border-t">
                    <td className="px-3 py-2">{s.label}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.count}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{score(s.avg)}</td>
                    <td className={cn('px-3 py-2 text-right tabular-nums', s.low > 0 && 'text-destructive')}>{s.low}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="space-y-2">
        <h2 className="font-medium">Khách đánh giá thấp cần liên hệ</h2>
        {hub.queue.length === 0 ? <EmptyState title="Không có đánh giá thấp nào cần xử lý" /> : (
          <ul className="space-y-3">
            {hub.queue.map((q) => (
              <li key={q.id} className={cn('space-y-2 rounded-xl border bg-card p-4 text-sm', q.overdue && 'border-destructive')}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-destructive">{q.ratingRaw ? `${Number(q.ratingRaw).toLocaleString('vi-VN')}/${q.ratingScale}` : `${q.rating}/5`}</span>
                  <span>{q.sourceLabel}</span>
                  <span className="text-muted-foreground">{fmtDate(q.reviewedAt)}{q.reviewerName ? `, ${q.reviewerName}` : ''}</span>
                  {q.topics.map((t) => <Badge key={t} variant="secondary">{REPUTATION_TOPIC_LABEL[t]}</Badge>)}
                  <span className="ml-auto flex items-center gap-2">
                    {q.overdue && <Badge variant="destructive">Quá hạn</Badge>}
                    <Badge variant={STATUS_VARIANT[q.recoveryStatus]}>{RECOVERY_STATUS_LABEL[q.recoveryStatus]}</Badge>
                  </span>
                </div>
                {q.title && <div className="font-medium">{q.title}</div>}
                <p className="whitespace-pre-line">{q.body}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {q.reservation ? <span>Đặt phòng {q.reservation.code} · {q.reservation.guest.fullName} · {fmtDate(q.reservation.checkIn)} đến {fmtDate(q.reservation.checkOut)}</span> : <span>Chưa gắn đặt phòng</span>}
                  {q.recoveryDueAt && q.recoveryStatus === 'UNANSWERED' && <span>Hạn liên hệ {fmtDateTime(q.recoveryDueAt)}</span>}
                  {q.recoveryEscalatedAt && <span>Đã báo quản trị chuỗi {fmtDateTime(q.recoveryEscalatedAt)}</span>}
                  {q.outreachAt && <span>Liên hệ {CHANNEL[q.outreachChannel ?? ''] ?? q.outreachChannel} lúc {fmtDateTime(q.outreachAt)} ({q.outreachBy}): {q.outreachNote}</span>}
                  {q.resolvedAt && <span>Xử lý xong {fmtDateTime(q.resolvedAt)} ({q.resolvedBy}): {q.resolutionNote}</span>}
                </div>
                {canEdit && q.recoveryStatus !== 'RESOLVED' && <TagEditor id={q.id} topics={q.topics} reservationCode={q.reservation?.code ?? null} />}
                {canRecover && q.recoveryStatus !== 'RESOLVED' && <RecoveryActions id={q.id} status={q.recoveryStatus} subject={`${q.sourceLabel} · ${q.reservation?.guest.fullName ?? q.reviewerName ?? 'khách'}`} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canEdit && (
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Tải đánh giá từ tệp CSV</h2>
          <ImportReviews pid={pid} />
        </section>
      )}
    </div>
  );
}
