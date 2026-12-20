import Link from 'next/link';
import { fmtDate, RECOVERY_STATUS_LABEL, REPUTATION_TOPIC_LABEL, type RecoveryStatus, type ReputationTopic } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { MergedTabs } from '@/components/pms/merged-tabs';
import { PropertyChips } from '@/components/pms/property';
import { hasPermAt } from '@/lib/perm';
import { AddReviewForm, ReviewActions } from './forms';
import { SOURCES } from './sources';

type Review = {
  id: string; source: string; rating: number; language: string; title: string | null; body: string; reviewerName: string | null; reviewedAt: string;
  sentiment: string; tags: string[]; needsApproval: boolean; responseDraft: string | null; responseBy: string | null; responseByType: string | null;
  responseStatus: string; approvedBy: string | null; publishedAt: string | null; topics: ReputationTopic[]; recoveryStatus: RecoveryStatus | null;
};
type List = { rows: Review[]; pending: number; bySource: { source: string; count: number; avg: number | null }[] };

const STATUS: Record<string, string> = { NONE: 'Chưa phản hồi', DRAFT: 'Đã soạn', PENDING_MANAGER_APPROVAL: 'Chờ quản lý duyệt', APPROVED: 'Đã duyệt, chờ đăng', PUBLISHED: 'Đã đăng', REJECTED: 'Bị trả lại' };
const TAG: Record<string, string> = { SAFETY: 'An toàn', HYGIENE: 'Vệ sinh', STAFF: 'Nhân viên', NOISE: 'Tiếng ồn', FOOD: 'Ăn uống', VALUE: 'Giá trị', WIFI: 'Wifi' };
const SENT: Record<string, string> = { POSITIVE: 'text-success', NEUTRAL: 'text-muted-foreground', NEGATIVE: 'text-destructive' };

/** Phase 43: đánh giá khách trên các kênh, phân loại tự động, phản hồi phải qua quản lý duyệt khi điểm thấp hoặc nói về an toàn, vệ sinh */
export default async function ReviewsPage(props0: { searchParams: Promise<{ property?: string; status?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const ok = (pid: string | null) => me.roles.some((r) => ['ADMIN', 'MANAGER', 'SALES', 'FRONT_OFFICE', 'VIEWER'].includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => ok(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Chỉ kinh doanh, lễ tân, quản lý xem được đánh giá khách" />;
  const status = STATUS[searchParams.status ?? ''] ? searchParams.status! : '';
  const data = await api<List>(`/properties/${pid}/reviews${status ? `?status=${status}` : ''}`);
  const canApprove = hasPermAt(me, 'SM.REVIEW.APPROVE', pid);
  const href = (s: string) => `/reviews?${new URLSearchParams({ property: pid, ...(s ? { status: s } : {}) })}`;
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Đánh giá khách" description="Ghi nhận đánh giá từ Google, OTA, khảo sát. Điểm dưới 4/5 hoặc nhắc tới an toàn, vệ sinh thì phản hồi phải được quản lý duyệt. Hệ thống không tự đăng lên kênh." />
      <MergedTabs me={me} group="reputation" active="/reviews" property={pid} />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/reviews?property=${id}`} />}
      <Link href={`/reviews/hub?property=${pid}`} className="text-sm text-primary underline underline-offset-4">Trung tâm danh tiếng: chủ đề, khách đánh giá thấp cần liên hệ</Link>
      <div className="flex flex-wrap gap-3 text-sm">
        {data.bySource.map((s) => <span key={s.source} className="rounded-md border border-border px-2 py-1">{SOURCES[s.source]?.label ?? s.source}: <b>{s.avg ?? '–'}</b>/5 ({s.count})</span>)}
        {data.pending > 0 && <a href={href('PENDING_MANAGER_APPROVAL')} className="rounded-md border border-warning px-2 py-1 text-warning">{data.pending} phản hồi chờ duyệt</a>}
      </div>
      <nav aria-label="Lọc đánh giá" className="flex flex-wrap gap-2 text-sm">
        {[['', 'Tất cả'], ...Object.entries(STATUS)].map(([k, l]) => <a key={k} href={href(k)} className={k === status ? 'font-semibold text-primary' : 'text-muted-foreground hover:text-foreground'}>{l}</a>)}
      </nav>
      {data.rows.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có đánh giá.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {data.rows.map((r) => (
            <li key={r.id} className="space-y-2 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`font-semibold ${SENT[r.sentiment] ?? ''}`}>{r.rating}/5</span>
                <span>{SOURCES[r.source]?.label ?? r.source}</span>
                <span className="text-muted-foreground">{fmtDate(r.reviewedAt)}{r.reviewerName ? `, ${r.reviewerName}` : ''}</span>
                {r.tags.map((t) => <span key={t} className="rounded bg-secondary px-1.5 text-xs">{TAG[t] ?? t}</span>)}
                {r.topics?.map((t) => <span key={t} className="rounded border border-border px-1.5 text-xs">{REPUTATION_TOPIC_LABEL[t] ?? t}</span>)}
                {r.recoveryStatus && <Link href={`/reviews/hub?property=${pid}`} className={`rounded border px-1.5 text-xs ${r.recoveryStatus === 'RESOLVED' ? 'border-success text-success' : 'border-destructive text-destructive'}`}>{RECOVERY_STATUS_LABEL[r.recoveryStatus]}</Link>}
                {r.needsApproval && <span className="rounded border border-warning px-1.5 text-xs text-warning">Cần quản lý duyệt</span>}
                <span className="ml-auto text-xs text-muted-foreground">{STATUS[r.responseStatus] ?? r.responseStatus}</span>
              </div>
              {r.title && <div className="font-medium">{r.title}</div>}
              <p className="whitespace-pre-line">{r.body}</p>
              {r.responseStatus === 'PUBLISHED' ? (
                <p className="rounded-md bg-secondary p-2 whitespace-pre-line">{r.responseDraft}</p>
              ) : (
                <ReviewActions id={r.id} status={r.responseStatus} draft={r.responseDraft} canApprove={canApprove} needsApproval={r.needsApproval} />
              )}
              {r.responseBy && <div className="text-xs text-muted-foreground">Soạn: {r.responseBy}{r.responseByType === 'AI_AGENT' ? ' (trợ lý AI)' : ''}{r.approvedBy ? `, duyệt: ${r.approvedBy}` : ''}{r.publishedAt ? `, đăng ${fmtDate(r.publishedAt)}` : ''}</div>}
            </li>
          ))}
        </ul>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Ghi đánh giá mới</h2>
        <AddReviewForm pid={pid} />
      </section>
    </div>
  );
}
