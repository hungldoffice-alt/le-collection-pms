import { CONCIERGE_ACTOR, CONVO_CHANNEL_LABEL, CONVO_STATUS_LABEL, effectiveAiMode, fmtDate, fmtDateTime, formatVnd, hasRooms, SOFT_HOLD_STATUS_LABEL, type ConvoStatus, type SoftHoldStatus } from '@lc/shared';
import Link from 'next/link';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { AiModeToggle, AutoRefresh, Composer, ConvoActions, Countdown, GuestLink, HoldPanel, ReleaseHold } from './client';
import type { AiModeState, ConvoList, ConvoView, HoldList } from './types';
import { NoAccess } from '@/components/pms/no-access';
import { ui } from '@/lib/ui';

const CH_TONE = { ZALO: 'info', WHATSAPP: 'success', WEBCHAT: 'secondary' } as const;
const HOLD_VARIANT: Record<SoftHoldStatus, 'warning' | 'success' | 'secondary' | 'outline'> = { ACTIVE: 'warning', CONVERTED: 'success', EXPIRED: 'secondary', RELEASED: 'outline' };
const FILTERS = [['OPEN', 'Chờ trả lời'], ['WAITING', 'Chờ khách'], ['CLOSED', 'Đã xong'], ['mine', 'Của tôi']] as const;

/**
 * Phase 165 + 166: hộp thư khách hợp nhất (Zalo OA, WhatsApp, chat trên trang đặt phòng). Mỗi khách một cuộc trò chuyện, tự gắn hồ sơ khi số điện thoại
 * khớp; trả lời ngay trong PMS, xem lịch sử ở và phòng trống, giữ phòng 15 phút kèm mã VietQR đặt cọc. Tab Giữ phòng chờ cọc theo dõi tỉ lệ chốt cọc.
 */
export default async function GuestInboxPage(
  props0: { searchParams: Promise<{ property?: string; tab?: string; f?: string; c?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const perm = (code: string, pid: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(code));
  const mine = props.filter((p) => p.status !== 'CLOSED' && hasRooms(p.kind) && perm('FO.INBOX', p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <NoAccess what="dùng hộp thư khách" who="lễ tân, kinh doanh và quản lý" code="FO.INBOX" />;
  const prop = mine.find((p) => p.id === pid)!;
  const today = prop.businessDate.slice(0, 10);
  const tab = searchParams.tab === 'holds' ? 'holds' : 'inbox';
  const f = FILTERS.find(([k]) => k === searchParams.f)?.[0] ?? 'OPEN';
  const canHold = perm('FO.SOFTHOLD', pid);
  const qs = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ property: pid, ...(tab === 'holds' ? { tab } : {}), ...(f !== 'OPEN' ? { f } : {}) });
    for (const [k, v] of Object.entries(o)) v === undefined ? p.delete(k) : p.set(k, v);
    return `/guest-inbox?${p}`;
  };

  if (tab === 'holds') {
    const holds = await api<HoldList>(`/properties/${pid}/soft-holds`).catch(() => null);
    return (
      <div className="max-w-6xl space-y-4">
        <Header pid={pid} mine={mine} qs={qs} tab={tab} />
        {!holds ? <EmptyState title="Không đọc được danh sách giữ phòng" /> : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Stat label="Đang giữ" value={holds.summary.active} />
              <Stat label="Đã nhận cọc (30 ngày)" value={holds.summary.converted} sub={formatVnd(BigInt(holds.summary.depositConverted))} />
              <Stat label="Hết giờ, tự nhả" value={holds.summary.expired} />
              <Stat label="Nhả tay" value={holds.summary.released} />
              <Stat label="Tỉ lệ chốt cọc" value={holds.summary.conversionPct === null ? '—' : `${holds.summary.conversionPct}%`} />
            </div>
            {holds.holds.length === 0 ? <EmptyState title="Chưa có lượt giữ phòng nào trong 30 ngày" description="Giữ phòng từ một cuộc trò chuyện ở tab Hộp thư." action={<Link className={ui.ghost} href={qs({ tab: undefined, c: undefined })}>Mở Hộp thư</Link>} /> : (
              <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Đặt phòng</th><th>Khách</th><th>Phòng</th><th>Ngày ở</th><th className="text-right">Cọc</th><th>Trạng thái</th><th>Người giữ</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>
                  {holds.holds.map((h) => (
                    <tr key={h.id} className="border-t border-border align-top">
                      <td className="py-1.5"><Link className="text-primary hover:underline" href={`/reservations/${h.reservation.id}`}>{h.reservation.code}</Link></td>
                      <td>{h.reservation.guest}{h.conversationId && <Link className="ml-1 text-xs text-muted-foreground hover:underline" href={`/guest-inbox?property=${pid}&c=${h.conversationId}`}>tin nhắn</Link>}</td>
                      <td>{h.reservation.room ?? '-'} <span className="text-xs text-muted-foreground">{h.reservation.roomType}</span></td>
                      <td className="whitespace-nowrap">{fmtDate(h.reservation.checkIn)} – {fmtDate(h.reservation.checkOut)}</td>
                      <td className="text-right tabular-nums">{formatVnd(BigInt(h.deposit))}</td>
                      <td>
                        <Badge variant={HOLD_VARIANT[h.status]}>{SOFT_HOLD_STATUS_LABEL[h.status]}</Badge>
                        {h.status === 'ACTIVE' && <div className="text-xs">còn <Countdown until={h.expiresAt} expired="đang nhả" /></div>}
                        {h.closeReason && <div className="text-xs text-muted-foreground">{h.closeReason}</div>}
                      </td>
                      <td className="text-xs">{h.createdBy}<div className="text-muted-foreground">{fmtDateTime(h.createdAt)}</div></td>
                      <td>{h.status === 'ACTIVE' && canHold && <ReleaseHold id={h.id} label={`${h.reservation.code} · ${h.reservation.guest}`} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
            <AutoRefresh seconds={30} />
          </>
        )}
      </div>
    );
  }

  const list = await api<ConvoList>(`/guest-conversations?propertyId=${pid}${f === 'mine' ? '&mine=1' : `&status=${f}`}`).catch(() => null);
  const cid = searchParams.c && /^[0-9a-f-]{36}$/.test(searchParams.c) ? searchParams.c : null;
  const [selected, aiState, conciergeOn] = await Promise.all([
    cid ? api<ConvoView>(`/guest-conversations/${cid}`).catch(() => null) : null,
    cid ? api<AiModeState>(`/guest-conversations/${cid}/ai-mode`).catch(() => null) : null,
    api<{ on: boolean }>(`/properties/${pid}/ai-concierge`).then((r) => r.on).catch(() => false),
  ]);
  // số phút giữ phòng do máy chủ cấu hình (SOFT_HOLD_MINUTES), lấy kèm danh sách đang giữ
  const holdMinutes = canHold ? ((await api<HoldList>(`/properties/${pid}/soft-holds?status=ACTIVE`).catch(() => null))?.minutes ?? 15) : 15;
  return (
    <div className="max-w-7xl space-y-4">
      <Header pid={pid} mine={mine} qs={qs} tab={tab} />
      <div className="flex flex-wrap gap-1 text-sm">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={qs({ f: k === 'OPEN' ? undefined : k, c: undefined })} className={cn('rounded-full border px-3 py-1', k === f ? 'border-primary bg-primary/10' : 'border-border')}>
            {label}{k !== 'mine' && list && <span className="ml-1 tabular-nums text-muted-foreground">{list.counts[k] ?? 0}</span>}
          </Link>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(260px,340px)_1fr]">
        <aside className="space-y-1">
          {!list ? <EmptyState title="Không đọc được hộp thư" /> : list.conversations.length === 0 ? <EmptyState title="Không có cuộc trò chuyện nào" description="Tin khách nhắn Zalo OA, WhatsApp và khung chat trên trang đặt phòng sẽ hiện ở đây." /> : list.conversations.map((c) => (
            <Link key={c.id} href={qs({ c: c.id })} className={cn('block rounded-lg border px-3 py-2 text-sm transition-colors', selected?.conversation.id === c.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-secondary/60')}>
              <div className="flex items-center justify-between gap-2">
                <span className={cn('truncate', c.unread > 0 && 'font-semibold')}>{c.guest?.fullName ?? c.displayName ?? c.phone ?? 'Khách chưa rõ tên'}</span>
                <span className="shrink-0 text-2xs text-muted-foreground">{fmtDateTime(c.lastMessageAt)}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <Badge variant={CH_TONE[c.channel]}>{CONVO_CHANNEL_LABEL[c.channel]}</Badge>
                {c.unread > 0 && <Badge variant="destructive">{c.unread} mới</Badge>}
                {c.activeHold && <Badge variant="warning">Đang giữ phòng</Badge>}
                {!c.propertyId && <Badge variant="outline">Chưa phân cơ sở</Badge>}
                {c.propertyId === pid && effectiveAiMode(c, conciergeOn) === 'AI' && <Badge variant="info">AI đang trả lời</Badge>}
                {c.aiModeBy === 'ai-handoff' && c.status === 'OPEN' && <Badge variant="warning">AI chuyển nhân viên</Badge>}
                {c.guest?.vip && <Badge variant="gold">VIP</Badge>}
              </div>
              {c.last && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{c.last.direction === 'OUT' ? (c.last.sentBy === CONCIERGE_ACTOR ? 'AI: ' : 'Mình: ') : c.last.direction === 'NOTE' ? 'Ghi chú: ' : ''}{c.last.body}</p>}
            </Link>
          ))}
        </aside>
        <section>
          {!selected ? <EmptyState title="Chọn một cuộc trò chuyện" description="Trả lời khách, gắn hồ sơ, xem phòng trống và giữ phòng kèm mã cọc ngay tại đây." /> : (
            <Conversation v={selected} ai={aiState} me={me.username} pid={pid} today={today} canHold={canHold} minutes={holdMinutes} properties={mine.map((p) => ({ id: p.id, name: p.shortName || p.name }))} />
          )}
        </section>
      </div>
      <AutoRefresh />
    </div>
  );
}

function Header({ pid, mine, qs, tab }: { pid: string; mine: Property[]; qs: (o: Record<string, string | undefined>) => string; tab: string }) {
  return (
    <>
      <PageHeader title="Hộp thư khách" description="Tin khách nhắn Zalo OA, WhatsApp và chat trên trang đặt phòng về một chỗ. Trả lời trong khung giờ kênh cho phép (Zalo 48 giờ, WhatsApp 24 giờ từ tin cuối của khách), giữ phòng 15 phút và gửi mã VietQR đặt cọc. Cơ sở bật lễ tân AI thì AI trả lời trước, chuyển nhân viên khi cần." />
      {mine.length > 1 && <PropertyChips items={mine.map((p) => ({ id: p.id, name: p.name }))} active={pid} href={(id) => `/guest-inbox?property=${id}${tab === 'holds' ? '&tab=holds' : ''}`} />}
      <LinkTabs active={tab} items={[{ key: 'inbox', label: 'Hộp thư', href: qs({ tab: undefined, c: undefined }) }, { key: 'holds', label: 'Giữ phòng chờ cọc', href: qs({ tab: 'holds', c: undefined, f: undefined }) }]} />
    </>
  );
}

function Conversation({ v, ai, me, pid, today, canHold, minutes, properties }: { v: ConvoView; ai: AiModeState | null; me: string; pid: string; today: string; canHold: boolean; minutes: number; properties: { id: string; name: string }[] }) {
  const c = v.conversation;
  const g = v.guest;
  const name = g?.fullName ?? c.displayName ?? '';
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">{name || 'Khách chưa rõ tên'}</h2>
            <p className="text-xs text-muted-foreground">
              {CONVO_CHANNEL_LABEL[c.channel]}{c.phoneE164 && ` · ${c.phoneE164}`}{c.email && ` · ${c.email}`} · {CONVO_STATUS_LABEL[c.status as ConvoStatus]}
              {c.channel !== 'WEBCHAT' && c.window.closesAt && <> · nhắn tự do còn <Countdown until={c.window.closesAt} expired="đã hết khung" /></>}
            </p>
          </div>
          <ConvoActions id={c.id} status={c.status} assignedTo={c.assignedTo} me={me} propertyId={c.propertyId} properties={properties} />
        </div>
        {ai && <AiModeToggle id={c.id} state={ai} />}
        {ai?.mode === 'HUMAN' && ai.by === 'ai-handoff' && ai.handoffReason && (
          <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs">Lễ tân AI chuyển cho nhân viên{ai.handoffAt && ` lúc ${fmtDateTime(ai.handoffAt)}`}: {ai.handoffReason}</p>
        )}
        <ol className="max-h-[52vh] space-y-2 overflow-y-auto rounded-lg border border-border bg-secondary/30 p-3">
          {v.messages.map((m) => (
            <li key={m.id} className={cn('flex', m.direction === 'IN' ? 'justify-start' : 'justify-end')}>
              <div className={cn('max-w-[80%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm', m.direction === 'IN' ? 'bg-card shadow-sm' : m.direction === 'NOTE' ? 'border border-warning/40 bg-warning/10' : 'bg-primary text-primary-foreground')}>
                {m.direction === 'NOTE' && <div className="mb-0.5 text-2xs font-medium">Ghi chú nội bộ</div>}
                {m.direction === 'OUT' && m.sentBy === CONCIERGE_ACTOR && <div className="mb-0.5 text-2xs font-medium text-primary-foreground/80">Lễ tân AI</div>}
                {m.body}
                <div className={cn('mt-1 text-2xs', m.direction === 'OUT' ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
                  {fmtDateTime(m.createdAt)}{m.sentBy && m.sentBy !== CONCIERGE_ACTOR && ` · ${m.sentBy}`}{m.status === 'FAILED' && <span className="ml-1 font-medium text-destructive">Gửi lỗi: {m.error}</span>}
                </div>
              </div>
            </li>
          ))}
        </ol>
        <Composer id={c.id} windowOpen={c.window.open} channel={c.channel} aiActive={ai?.mode === 'AI'} />
      </div>
      <aside className="space-y-4 text-sm">
        <div className="space-y-2 rounded-lg border border-border p-3">
          <h3 className="font-medium">Hồ sơ khách</h3>
          {g ? (
            <div className="space-y-1">
              <p><Link className="text-primary hover:underline" href={`/guests/${g.id}`}>{g.fullName}</Link>{g.vip && <Badge variant="gold" className="ml-1">VIP</Badge>}{c.linkedBy === 'auto' && <span className="ml-1 text-xs text-muted-foreground">(tự gắn theo số điện thoại)</span>}</p>
              {g.blacklisted && <p className="text-xs text-destructive">Danh sách không nhận: {g.blacklistReason}</p>}
              {g.profile && <p className="text-xs text-muted-foreground">{g.profile.stays} lần ở, {g.profile.nights} đêm · giá trị trọn đời {formatVnd(BigInt(g.profile.ltv.net))}{g.profile.lastStay && ` · lần cuối ${fmtDate(g.profile.lastStay.checkOut)} tại ${g.profile.lastStay.property}`}</p>}
              {g.profile?.allergies.length ? <p className="text-xs text-warning">Dị ứng: {g.profile.allergies.map((a) => a.value).join(', ')}</p> : null}
              {g.marketingOptOutAt && <p className="text-xs text-muted-foreground">Đã ngừng nhận tin quảng bá từ {fmtDate(g.marketingOptOutAt)}</p>}
              {g.upcoming.length > 0 && (
                <ul className="text-xs">{g.upcoming.map((r) => <li key={r.id}><Link className="lc-row-link text-primary underline underline-offset-4" href={`/reservations/${r.id}`}>{r.code}</Link> · {r.property} · {fmtDate(r.checkIn)} – {fmtDate(r.checkOut)}</li>)}</ul>
              )}
            </div>
          ) : null}
          <GuestLink id={c.id} guestId={g?.id ?? null} candidates={v.candidates} optOut={!!c.optOutAt || !!g?.marketingOptOutAt} />
        </div>
        <div className="space-y-2 rounded-lg border border-border p-3">
          <h3 className="font-medium">Phòng trống, giữ phòng {minutes} phút</h3>
          {!c.propertyId && <p className="text-xs text-warning">Cuộc trò chuyện chưa phân cơ sở: đang xem phòng của cơ sở đang chọn.</p>}
          <HoldPanel id={c.id} propertyId={c.propertyId ?? pid} today={today} guestName={name} canHold={canHold} minutes={minutes} />
          {v.holds.length > 0 && (
            <ul className="space-y-1 text-xs">
              {v.holds.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={HOLD_VARIANT[h.status as SoftHoldStatus]}>{SOFT_HOLD_STATUS_LABEL[h.status as SoftHoldStatus]}</Badge>
                  {h.reservation.code} · {fmtDate(h.reservation.checkIn)} – {fmtDate(h.reservation.checkOut)} · cọc {formatVnd(BigInt(h.deposit))}
                  {h.status === 'ACTIVE' && <>· còn <Countdown until={h.expiresAt} expired="đang nhả" />{canHold && <ReleaseHold id={h.id} label={`${h.reservation.code} · ${name}`} />}</>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
