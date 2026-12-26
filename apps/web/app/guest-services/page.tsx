import { AddSheet } from '@/components/pms/add-sheet';
import { fmtDate, fmtDateTime, hasRooms, LOST_CATEGORY_LABEL, LOST_DISPOSAL_LABEL, LOST_EVENT_LABEL, LOST_ID_TYPE_LABEL, LOST_PHOTO_STAGE_LABEL, LOST_STATUS_LABEL, type LostCategoryCode, type LostDisposalMethod, type LostPhotoStage } from '@lc/shared';
import Link from 'next/link';
import type { LostItem, Me, Property, ServiceTasks } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { hasPermAt } from '@/lib/perm';
import { api } from '@/lib/server-api';
import { EmptyState, Money, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { LinkTabs } from '@/components/ui/link-tabs';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { LostActions, LostForm, LostSearch, TaskButtons } from './services-client';

const TABS = [['tasks', 'Việc dịch vụ hôm nay'], ['lost', 'Đồ thất lạc']] as const;
const LOST_TABS = ['HELD', 'SEALED_IN_SAFE', 'RETURNED', 'SHIPPED', 'DISPOSED'] as const;
const time = (s: string) => fmtDateTime(s);

/** Dịch vụ đặc biệt cần chuẩn bị trong ngày (hoa, bánh, trái cây…) và sổ đồ thất lạc. */
export default async function GuestServicesPage(
  props0: { searchParams: Promise<{ property?: string; tab?: string; status?: string; q?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id && ['FRONT_OFFICE', 'HOUSEKEEPING', 'MANAGER', 'ADMIN'].includes(r.role))));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Phần này dành cho lễ tân, buồng phòng và quản lý" />;
  const isManager = me.roles.some((r) => r.role === 'ADMIN' || (r.role === 'MANAGER' && (r.propertyId === null || r.propertyId === prop.id)));
  const tab = TABS.some(([k]) => k === searchParams.tab) ? searchParams.tab! : 'tasks';
  const href = (t: string, pid = prop.id) => `/guest-services?property=${pid}&tab=${t}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Dịch vụ, đồ thất lạc" meta={`${prop.name} · ngày kinh doanh ${dmy(prop.businessDate)}`} />
      <PropertyChips items={allowed} active={prop.id} href={(id) => href(tab, id)} />
      <LinkTabs items={TABS.map(([k, label]) => ({ key: k, label, href: href(k) }))} active={tab} />
      {tab === 'tasks' ? <Tasks pid={prop.id} /> : <Lost pid={prop.id} status={searchParams.status} q={searchParams.q} isManager={isManager} canSafe={hasPermAt(me, 'HK.LOSTFOUND.SAFE', prop.id)} names={Object.fromEntries(props.map((p) => [p.id, p.name]))} />}
    </div>
  );
}

async function Tasks({ pid }: { pid: string }) {
  const t = await api<ServiceTasks>(`/properties/${pid}/service-tasks`);
  if (t.tasks.length === 0) return <EmptyState title={`Ngày ${dmy(t.date)} không có dịch vụ đặc biệt nào`} description="Lễ tân thêm dịch vụ (hoa, bánh, trái cây, trang trí trăng mật…) ở trang chi tiết đặt phòng." />;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {t.tasks.map((x) => (
        <li key={x.id} className={cn('space-y-2 rounded-xl border bg-card p-4', x.status === 'DONE' && 'opacity-70')}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium">{x.quantity > 1 && `${x.quantity} × `}{x.service.name}</span>
            <span className="text-sm font-semibold tabular-nums">{x.reservation.rooms.map((r) => r.room.number).join(', ') || '–'}</span>
          </div>
          <div className="text-sm text-muted-foreground">
            <Link className="lc-row-link underline underline-offset-4" href={`/reservations/${x.reservation.id}`}>{x.reservation.code}</Link> · {x.reservation.guest.fullName}
            {x.service.price !== '0' && <> · <Money value={(BigInt(x.service.price) * BigInt(x.quantity)).toString()} /></>}
          </div>
          {x.note && <p className="text-sm">{x.note}</p>}
          {x.status === 'DONE' ? <p className="text-xs text-success">Đã xong{x.doneBy && ` · ${x.doneBy}`}{x.doneAt && ` · ${time(x.doneAt)}`}</p> : <TaskButtons id={x.id} resId={x.reservation.id} checkedIn={x.reservation.status === 'CHECKED_IN'} />}
        </li>
      ))}
    </ul>
  );
}

async function Lost({ pid, status, q, isManager, canSafe, names }: { pid: string; status?: string; q?: string; isManager: boolean; canSafe: boolean; names: Record<string, string> }) {
  const st = status && (LOST_TABS as readonly string[]).includes(status) ? status : 'HELD';
  const term = (q ?? '').trim();
  const items = term.length >= 2 ? await api<LostItem[]>(`/lost-items/search?q=${encodeURIComponent(term)}`) : await api<LostItem[]>(`/properties/${pid}/lost-items?status=${st}`);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {LOST_TABS.map((k) => (
            <Link key={k} href={`/guest-services?property=${pid}&tab=lost&status=${k}`} className={cn('rounded-full border px-3 py-1', !term && st === k ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}>{LOST_STATUS_LABEL[k]}</Link>
          ))}
          <LostSearch pid={pid} initial={term} />
        </div>
        {term.length >= 2 && <p className="text-xs text-muted-foreground">Đồ còn giữ ở mọi cơ sở anh/chị xem được, khớp “{term}” (mô tả, mã sổ, tên khách, số phòng).</p>}
        {items.length === 0 ? <EmptyState title={term ? 'Không tìm thấy đồ nào còn giữ' : 'Không có đồ nào ở mục này'} /> : (
          <ul className="space-y-3">
            {items.map((it) => (
              <li key={it.id} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{it.description}</span>
                  <span className="flex items-center gap-2">
                    {it.highValue && <Badge variant="gold">Giá trị cao</Badge>}
                    {it.status === 'SEALED_IN_SAFE' && <Badge variant="info">Niêm phong {it.sealNo}</Badge>}
                    <span className="text-xs tabular-nums text-muted-foreground">{it.itemNo}</span>
                  </span>
                </div>
                <div className="text-muted-foreground">
                  {it.category && it.category !== 'OTHER' && `${LOST_CATEGORY_LABEL[it.category as LostCategoryCode] ?? it.category} · `}
                  {it.estimatedValue && <>ước <Money value={it.estimatedValue} /> · </>}
                  {term && it.propertyId !== pid && `${names[it.propertyId] ?? it.propertyId} · `}
                  Nhặt ở {it.location}{it.roomNumber && ` (phòng ${it.roomNumber})`} · {time(it.foundAt)} · {it.foundBy}
                  {it.storedAt && ` · cất tại ${it.storedAt}`}
                  {it.guestName && ` · có thể của ${it.guestName}`}
                </div>
                {it.match && (
                  <p className="text-xs">
                    {it.match.kind === 'IN_HOUSE' ? 'Khách đang ở phòng này' : 'Khách trả phòng này gần nhất'}: <Link className="underline" href={`/reservations/${it.match.reservationId}`}>{it.match.code}</Link> · {it.match.guestName} · {fmtDate(it.match.checkIn)} – {fmtDate(it.match.checkOut)}
                  </p>
                )}
                {it.sealOverdue && <p role="alert" className="text-xs text-destructive">Đồ giá trị cao chưa niêm phong cất két: báo trưởng ca / quản lý ngay.</p>}
                {it.status === 'RETURNED' && <p>{LOST_STATUS_LABEL.RETURNED}{it.returnedTo && ` cho ${it.returnedTo}`}{it.recipientIdType && ` · đối chiếu ${LOST_ID_TYPE_LABEL[it.recipientIdType as keyof typeof LOST_ID_TYPE_LABEL] ?? it.recipientIdType} …${it.recipientIdLast4}`}{it.closedAt && ` · ${time(it.closedAt)}`}{it.releasedBy && ` · ${it.releasedBy}`}</p>}
                {it.status === 'SHIPPED' && <p>{LOST_STATUS_LABEL.SHIPPED} cho {it.returnedTo} · {it.carrier} {it.trackingNo}{it.closedAt && ` · ${time(it.closedAt)}`}</p>}
                {it.status === 'DISPOSED' && <p>{it.disposalMethod ? LOST_DISPOSAL_LABEL[it.disposalMethod as LostDisposalMethod] : LOST_STATUS_LABEL.DISPOSED}{it.disposalRef && ` · biên bản ${it.disposalRef}`}{it.closedAt && ` · ${time(it.closedAt)}`}{it.closeNote && ` · ${it.closeNote}`}</p>}
                {!!it.photos?.length && (
                  <div className="flex flex-wrap gap-2">
                    {it.photos.map((ph) => (
                      <a key={ph.id} href={`/guest-services/lost-photo?id=${it.id}&media=${ph.id}`} target="_blank" rel="noreferrer" className="space-y-0.5 text-center text-2xs text-muted-foreground">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/guest-services/lost-photo?id=${it.id}&media=${ph.id}`} alt={`Ảnh ${ph.stage ? LOST_PHOTO_STAGE_LABEL[ph.stage as LostPhotoStage] : ''}`} className="h-16 w-16 rounded-md border object-cover" loading="lazy" />
                        <span className="block">{ph.stage ? LOST_PHOTO_STAGE_LABEL[ph.stage as LostPhotoStage] : 'Ảnh'}</span>
                      </a>
                    ))}
                  </div>
                )}
                {!!it.events?.length && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted-foreground">Chuỗi giao nhận ({it.events.length} bước)</summary>
                    <ol className="mt-1 space-y-0.5 border-l pl-3">
                      {it.events.map((e) => (
                        <li key={e.id}><span className="tabular-nums text-muted-foreground">{time(e.at)}</span> · {LOST_EVENT_LABEL[e.kind] ?? e.kind}{e.stage && ` (${LOST_PHOTO_STAGE_LABEL[e.stage as LostPhotoStage] ?? e.stage})`}{e.location && ` · ${e.location}`}{e.note && ` · ${e.note}`} · {e.actor}</li>
                      ))}
                    </ol>
                  </details>
                )}
                {(it.status === 'HELD' || it.status === 'SEALED_IN_SAFE') && <LostActions item={{ id: it.id, status: it.status, highValue: !!it.highValue, storedAt: it.storedAt, label: `${it.itemNo} · ${it.description}` }} canDispose={isManager} canSafe={canSafe} />}
              </li>
            ))}
          </ul>
        )}
      </div>
      <AddSheet label="Ghi đồ thất lạc"><LostForm propertyId={pid} /></AddSheet>
    </div>
  );
}
