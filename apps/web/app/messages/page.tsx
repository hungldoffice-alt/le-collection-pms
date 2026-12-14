import { hasRooms } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { LinkTabs } from '@/components/ui/link-tabs';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { MessageRow, RunNowButton, SurveyCard, TemplateEditor } from './messages-client';
import { ReviewLinksForm } from './review-links';
import { CHANNEL_LABEL, type MsgChannel, type MsgStatus, type Outbox, type SurveyBoard, type Template } from './types';

const STAFF = ['FRONT_OFFICE', 'MANAGER', 'VIEWER'];
const STATUSES: MsgStatus[] = ['QUEUED', 'SENT', 'FAILED', 'SKIPPED'];

/** Tin nhắn tự động trước khi đến, sau khi đi (kèm khảo sát) qua Zalo ZNS, WhatsApp, email. */
export default async function MessagesPage(
  props: { searchParams: Promise<{ property?: string; tab?: string; status?: string }> }
) {
  const searchParams = await props.searchParams;
  const [me, all] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const roleAt = (pid: string, roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid)));
  const allowed = all.filter((p) => hasRooms(p.kind) && roleAt(p.id, STAFF));
  const pid = searchParams.property && allowed.some((p) => p.id === searchParams.property) ? searchParams.property : allowed[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở lưu trú nào.</p>;
  const prop = allowed.find((p) => p.id === pid)!;
  const isManager = roleAt(pid, ['MANAGER']);
  const canAct = roleAt(pid, ['FRONT_OFFICE', 'MANAGER']);
  const tab = searchParams.tab === 'surveys' ? 'surveys' : searchParams.tab === 'templates' && isManager ? 'templates' : 'outbox';
  const status = STATUSES.includes(searchParams.status as MsgStatus) ? (searchParams.status as MsgStatus) : undefined;
  const bd = prop.businessDate.slice(0, 10);
  const from = new Date(Date.parse(bd) - 29 * 86_400_000).toISOString().slice(0, 10);
  const href = (o: Record<string, string>) => '/messages?' + new URLSearchParams({ property: pid, ...o }).toString();

  const [outbox, surveys, templates] = await Promise.all([
    api<Outbox>(`/properties/${pid}/guest-messages${status ? `?status=${status}` : ''}`),
    api<SurveyBoard>(`/properties/${pid}/surveys?from=${from}&to=${bd}`),
    tab === 'templates' ? api<Template[]>('/message-templates') : Promise.resolve([] as Template[]),
  ]);
  const reviewLinks = tab === 'surveys' ? await api<Record<string, string>>(`/properties/${pid}/review-links`).catch(() => ({})) : {};
  const s = surveys.summary;
  const off = (Object.keys(outbox.channels) as MsgChannel[]).filter((c) => !outbox.channels[c]);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader
        title="Tin nhắn khách"
        description="Tự gửi lời chào 2 ngày trước khi đến và lời cảm ơn kèm khảo sát sau khi trả phòng. Tin Zalo, WhatsApp chỉ gửi từ 8 giờ đến 21 giờ."
        actions={isManager ? <RunNowButton propertyId={pid} /> : undefined}
      />
      {allowed.length > 1 && <PropertyChips items={allowed} active={pid} href={(id) => href({ property: id, tab })} />}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Đã gửi" value={outbox.summary.SENT} sub={`${outbox.summary.QUEUED} chờ gửi`} />
        <Stat label="Lỗi" value={outbox.summary.FAILED} tone={outbox.summary.FAILED ? 'down' : undefined} sub={outbox.summary.FAILED ? 'cần xem lại' : 'không có'} />
        <Stat label="Điểm 30 ngày" value={s.average ?? '–'} sub={`${s.responses}/${s.invitationsSent} khách trả lời`} />
        <Stat label="NPS" value={s.nps ?? '–'} tone={s.unhandled ? 'down' : undefined} sub={s.unhandled ? `${s.unhandled} góp ý chưa xử lý` : 'thang −100 đến 100'} />
      </div>
      {off.length > 0 && (
        <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
          Chưa kết nối {off.map((c) => CHANNEL_LABEL[c]).join(', ')}. Tin qua kênh này sẽ báo lỗi; kết nối xong (README, mục Tin nhắn khách) thì bấm Gửi lại.
        </p>
      )}
      <LinkTabs
        active={tab}
        items={[
          { key: 'outbox', label: 'Hộp thư đi', href: href({}) },
          { key: 'surveys', label: 'Khảo sát', href: href({ tab: 'surveys' }), count: s.unhandled || undefined },
          ...(isManager ? [{ key: 'templates', label: 'Mẫu tin', href: href({ tab: 'templates' }) }] : []),
        ]}
      />

      {tab === 'outbox' && (
        <>
          <StatusFilter active={status} counts={outbox.summary} href={(st) => href(st ? { status: st } : {})} />
          {outbox.items.length === 0 ? (
            <EmptyState title="Chưa có tin nào" description="Hệ thống tự lên lịch mỗi 10 phút cho đặt phòng sắp đến và khách vừa trả phòng." />
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {outbox.items.map((m) => <MessageRow key={m.id} m={m} canRetry={canAct} />)}
            </ul>
          )}
        </>
      )}

      {tab === 'surveys' && <ReviewLinksForm pid={pid} initial={reviewLinks} canEdit={isManager} />}
      {tab === 'surveys' &&
        (surveys.items.length === 0 ? (
          <EmptyState title="Chưa có khảo sát trong 30 ngày" description="Khách nhận liên kết khảo sát trong tin cảm ơn sau khi trả phòng. Dưới 4 sao hoặc điểm giới thiệu từ 6 trở xuống sẽ cần xử lý." />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {surveys.items.map((r) => <SurveyCard key={r.id} r={r} canHandle={canAct} />)}
          </ul>
        ))}

      {tab === 'templates' && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Mẫu ZNS và WhatsApp phải được Zalo, Meta duyệt trước; ở đây chỉ nhập mã mẫu. Mẫu email soạn trực tiếp. Mẫu riêng của cơ sở được ưu tiên hơn mẫu dùng chung.
          </p>
          <ul className="grid gap-3">
            {templates.filter((t) => t.propertyId === '*' || t.propertyId === pid).map((t) => <TemplateEditor key={t.id} t={t} />)}
          </ul>
        </div>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<MsgStatus, string> = { QUEUED: 'Chờ gửi', SENT: 'Đã gửi', FAILED: 'Lỗi', SKIPPED: 'Bỏ qua' };

function StatusFilter({ active, counts, href }: { active?: MsgStatus; counts: Record<MsgStatus, number>; href: (s?: MsgStatus) => string }) {
  const all = Object.values(counts).reduce((a, b) => a + b, 0);
  const chip = (key: MsgStatus | undefined, label: string, n: number) => (
    <Link
      key={key ?? 'all'}
      href={href(key)}
      aria-current={active === key ? 'true' : undefined}
      className={cn('inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm', active === key ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}
    >
      {label} <span className="tabular-nums opacity-80">{n}</span>
    </Link>
  );
  return (
    <div className="flex flex-wrap gap-2">
      {chip(undefined, 'Tất cả', all)}
      {(Object.keys(STATUS_LABEL) as MsgStatus[]).map((s) => chip(s, STATUS_LABEL[s], counts[s]))}
    </div>
  );
}

