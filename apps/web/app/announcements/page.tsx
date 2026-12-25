import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { fmtDateTime, fmtTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { CancelButton, ComposeForm, RuleToggle } from './announce-client';
import type { AnnouncementRow, SpeakerRow, VoiceRule } from './types';

const STATUS: Record<AnnouncementRow['status'], string> = { SCHEDULED: 'Hẹn giờ', SENT: 'Đã phát', CANCELLED: 'Đã huỷ' };

/** Phát thông báo ra loa: soạn và phát (ngay, hẹn giờ, khẩn), đọc tự động việc mới, nhật ký loa đã nhận */
export default async function AnnouncementsPage(props0: { searchParams: Promise<{ property?: string; kind?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SYS.ANNOUNCE', p.id) || hasPermAt(me, 'SYS.SPEAKER', p.id));
  if (!mine.length) return <EmptyState title="Chưa được cấp quyền phát thông báo ra loa" description="Quản lý, lễ tân và giám sát bộ phận được cấp quyền này." />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const kind = searchParams.kind === 'MANUAL' || searchParams.kind === 'AUTO' ? searchParams.kind : '';
  const canSend = hasPermAt(me, 'SYS.ANNOUNCE', pid);
  const canManage = hasPermAt(me, 'SYS.SPEAKER', pid) && me.roles.some((r) => (r.role === 'MANAGER' || r.role === 'ADMIN') && (r.propertyId === null || r.propertyId === pid));
  const [log, rules] = await Promise.all([
    api<{ items: AnnouncementRow[]; speakers: SpeakerRow[] }>(`/properties/${pid}/announcements?limit=60${kind ? `&kind=${kind}` : ''}`).catch(() => ({ items: [] as AnnouncementRow[], speakers: [] as SpeakerRow[] })),
    api<VoiceRule[]>(`/properties/${pid}/voice-rules`).catch(() => [] as VoiceRule[]),
  ]);
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const q = (k: string) => `/announcements?property=${pid}${k ? `&kind=${k}` : ''}`;

  return (
    <div className="max-w-6xl space-y-8">
      <PageHeader
        title="Phát thông báo ra loa"
        description="Gõ thông báo, chọn bộ phận: loa của bộ phận đó kêu chuông rồi đọc bằng giọng tiếng Việt và hiện chữ trên màn hình. Loa đặt ở khu khách chỉ đọc câu bạn chọn phát cho khách, không bao giờ đọc tên khách hay số tiền."
        actions={canManage ? <Link href={`/announcements/speakers?property=${pid}`} className="text-sm font-medium text-primary underline-offset-2 hover:underline">Máy loa</Link> : undefined}
      />
      {mine.length > 1 && (
        <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
          <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        </FilterForm>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {canSend ? <ComposeForm pid={pid} speakers={log.speakers.filter((s) => s.isActive)} today={today} /> : <p className="text-sm text-muted-foreground">Bạn xem được nhật ký nhưng chưa có quyền phát thông báo.</p>}
        <section aria-labelledby="speakers-h" className="space-y-2">
          <h2 id="speakers-h" className="text-base font-semibold">Máy loa của cơ sở</h2>
          {log.speakers.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có máy loa nào. {canManage ? <Link className="text-primary underline" href={`/announcements/speakers?property=${pid}`}>Thêm loa</Link> : 'Nhờ quản lý thêm loa.'}</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card text-sm">
              {log.speakers.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0">
                    <span className="font-medium">{s.name}</span>
                    <span className="block text-xs text-muted-foreground">{s.area === 'GUEST' ? 'Khu khách' : 'Khu nhân viên'} · {s.departmentLabels.join(', ')}{s.voiceOk === false ? ' · chưa có giọng tiếng Việt' : ''}</span>
                  </span>
                  <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-xs', s.online ? 'text-success' : 'text-muted-foreground')}>
                    <span aria-hidden className={cn('size-2 rounded-full', s.online ? 'bg-success' : 'bg-muted-foreground/40')} />
                    {s.online ? 'Đang nối' : s.lastSeenAt ? `Mất nối từ ${fmtDateTime(s.lastSeenAt)}` : 'Chưa mở'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="auto-h" className="space-y-2">
        <h2 id="auto-h" className="text-base font-semibold">Đọc tự động việc mới</h2>
        <p className="text-sm text-muted-foreground">Mỗi loại bật riêng cho cơ sở này; mặc định tắt. Chỉ đọc ở loa khu nhân viên của bộ phận nhận việc, không đọc tên khách.{canManage ? '' : ' Quản lý bật, tắt.'}</p>
        <ul className="divide-y rounded-xl border bg-card text-sm">
          {rules.map((r) => (
            <li key={r.type} className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
              <span className="min-w-0">
                <span className="font-medium">{r.label}</span>
                <span className="block text-xs text-muted-foreground">Ví dụ: “{r.example}”{r.updatedBy ? ` · ${r.updatedBy} đổi ${fmtDateTime(r.updatedAt!)}` : ''}</span>
              </span>
              <RuleToggle pid={pid} type={r.type} enabled={r.enabled} canEdit={canManage} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="log-h" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="log-h" className="text-base font-semibold">Nhật ký thông báo</h2>
          <nav className="flex gap-3 text-sm" aria-label="Lọc nhật ký">
            {[['', 'Tất cả'], ['MANUAL', 'Gõ tay'], ['AUTO', 'Tự động']].map(([k, l]) => (
              <Link key={k} href={q(k)} aria-current={kind === k ? 'page' : undefined} className={cn('underline-offset-2 hover:underline', kind === k ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{l}</Link>
            ))}
          </nav>
        </div>
        {log.items.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có thông báo nào.</p> : (
          <ul className="space-y-2">
            {log.items.map((a) => (
              <li key={a.id} className={cn('rounded-lg border bg-card p-3 text-sm', a.urgent && a.status !== 'CANCELLED' && 'border-destructive/50')}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className={cn('font-medium', a.status === 'CANCELLED' && 'text-muted-foreground line-through')}>{a.text}</span>
                  <span className="text-xs text-muted-foreground">
                    {a.urgent && <span className="text-destructive">Khẩn · </span>}
                    {a.kind === 'AUTO' ? `Tự động: ${a.autoLabel}` : a.createdBy} · {a.departmentLabel}{a.toGuestArea ? ' + khu khách' : ''}{a.repeatCount > 1 ? ` · đọc ${a.repeatCount} lần` : ''}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {STATUS[a.status]}{' '}
                    {a.status === 'SCHEDULED' ? `lúc ${fmtDateTime(a.scheduledAt!)}` : a.status === 'SENT' ? fmtDateTime(a.sentAt!) : `${a.cancelledBy?.startsWith('system') ? 'vì quá giờ hẹn' : `bởi ${a.cancelledBy}`} ${fmtDateTime(a.cancelledAt!)}`}
                    {a.status === 'SENT' && (a.expected === 0 ? ' · không có loa nào nhận' : ` · ${a.played}/${a.expected} loa đã đọc${a.delivered > a.played ? `, ${a.delivered - a.played} đã nhận chưa đọc` : ''}`)}
                  </span>
                  {a.status === 'SCHEDULED' && canSend && <CancelButton pid={pid} id={a.id} />}
                </div>
                {a.deliveries.length > 0 && (
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer text-muted-foreground">Từng loa</summary>
                    <ul className="mt-1 space-y-0.5">
                      {a.deliveries.map((d) => (
                        <li key={d.speakerId}>{d.speaker}: {d.playedAt ? `đã đọc ${fmtTime(d.playedAt)}` : d.receivedAt ? `đã nhận ${fmtTime(d.receivedAt)}, chưa đọc` : 'chưa nhận'}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
