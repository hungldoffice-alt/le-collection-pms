import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, Users } from 'lucide-react';
import { EmptyState, Money, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { StatusBadge } from '@/components/pms/status';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { LinkTabs } from '@/components/ui/link-tabs';
import type { Me, Property, SalesAgent } from '@/lib/api';
import { dm, dmHeader, dmy, weekday } from '@/lib/format';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { NewEventButton } from './mice-client';
import { type Diary, type EventRow, type EventStatus, type FunctionSpace, KIND_LABEL, SETUP_LABEL, STATUS_LABEL } from './types';
import { ui } from '@/lib/ui';

const addDays = (s: string, n: number) => new Date(Date.parse(s.slice(0, 10) + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** Thứ tự cột pipeline: việc cần làm trước nằm trước */
const PIPELINE: EventStatus[] = ['INQUIRY', 'TENTATIVE', 'DEFINITE'];

/** MICE: pipeline sự kiện, lịch không gian (function diary) và danh mục không gian của cơ sở. */
export default async function MicePage(
  props0: { searchParams: Promise<{ property?: string; tab?: string; from?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'SALES', 'FRONT_OFFICE', 'ACCOUNTANT', 'FNB', 'HOUSEKEEPING'].includes(r.role))));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Phần này dành cho kinh doanh và các bộ phận vận hành sự kiện" />;
  const canEdit = me.roles.some((r) => r.role === 'ADMIN' || (['SALES', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === prop.id)));
  const tab = ['events', 'diary', 'spaces'].includes(searchParams.tab ?? '') ? (searchParams.tab as string) : 'events';
  const href = (t: string, pid = prop.id) => `/mice?property=${pid}&tab=${t}`;
  const bd = prop.businessDate.slice(0, 10);
  const agents = canEdit ? await api<SalesAgent[]>('/sales/agents').catch(() => [] as SalesAgent[]) : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Sự kiện, MICE"
        description="Hội nghị, tiệc cưới, gala, đoàn incentive: giữ không gian, lên BEO cho các bộ phận và khối phòng cho đoàn."
        actionsFrom="sm"
        actions={canEdit ? <NewEventButton propertyId={prop.id} businessDate={bd} agents={agents.filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name }))} /> : undefined}
      />
      <PropertyChips items={allowed} active={prop.id} href={(id) => href(tab, id)} />
      <LinkTabs active={tab} items={[{ key: 'events', label: 'Sự kiện', href: href('events') }, { key: 'diary', label: 'Lịch không gian', href: href('diary') }, { key: 'spaces', label: 'Không gian', href: href('spaces') }, { key: 'tasks', label: 'Việc bộ phận', href: `/mice/tasks?property=${prop.id}` }]} />
      {tab === 'events' && <Events pid={prop.id} bd={bd} />}
      {tab === 'diary' && <DiaryView pid={prop.id} from={searchParams.from ?? bd} />}
      {tab === 'spaces' && <Spaces pid={prop.id} />}
      {canEdit && (
        <div className="fixed inset-x-0 bottom-[calc(var(--lc-bottom-nav)+env(safe-area-inset-bottom))] z-30 border-t bg-card/95 px-4 py-3 backdrop-blur sm:hidden">
          <NewEventButton propertyId={prop.id} businessDate={bd} agents={agents.filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name }))} block />
        </div>
      )}
    </div>
  );
}

function EventCard({ e }: { e: EventRow }) {
  const due = BigInt(e.depositRequired) - BigInt(e.depositPaid);
  return (
    <Link href={`/mice/${e.id}`} className="block rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-primary/40">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{e.code} · {KIND_LABEL[e.kind] ?? e.kind}</div>
          {/* Tên sự kiện là thứ nhân viên tìm: cho hai dòng, dài hơn mới cắt (có title để xem đủ) */}
          <div className="line-clamp-2 font-medium" title={e.name}>{e.name}</div>
        </div>
        <StatusBadge status={e.status} label={STATUS_LABEL[e.status]} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" />{e.startDate === e.endDate ? dmy(e.startDate) : `${dm(e.startDate)} đến ${dmy(e.endDate)}`}</span>
        <span className="inline-flex items-center gap-1"><Users className="size-3.5" />{e.pax} khách</span>
        {e.roomNights > 0 && <span>{e.roomNights} đêm phòng</span>}
      </div>
      <div className="mt-2 flex items-end justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{e.agent?.name ?? e.contactName}</span>
        <Money value={e.estimate.total} className="font-semibold" />
      </div>
      {e.optionExpired && <p className="mt-2 text-xs font-medium text-destructive">Quá hạn giữ chỗ {e.optionDate ? dmy(e.optionDate) : ''}: chốt hoặc nhả</p>}
      {e.status === 'DEFINITE' && due > 0n && <p className="mt-2 text-xs font-medium text-warning">Còn thiếu cọc <Money value={String(due)} /> ₫</p>}
    </Link>
  );
}

async function Events({ pid, bd }: { pid: string; bd: string }) {
  const events = await api<EventRow[]>(`/properties/${pid}/events?from=${addDays(bd, -30)}`);
  const open = events.filter((e) => PIPELINE.includes(e.status));
  const closed = events.filter((e) => !PIPELINE.includes(e.status));
  if (!events.length) return <EmptyState title="Chưa có sự kiện nào" description="Tạo sự kiện khi khách hỏi, giữ chỗ khi khách đồng ý, chốt khi đã ký hợp đồng và nhận cọc." />;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        {PIPELINE.map((s) => {
          const list = open.filter((e) => e.status === s);
          const sum = list.reduce((a, e) => a + BigInt(e.estimate.total), 0n);
          return (
            <section key={s} className="space-y-2">
              <h2 className="flex items-baseline justify-between text-sm font-semibold">
                <span>{STATUS_LABEL[s]} <span className="font-normal text-muted-foreground">({list.length})</span></span>
                <Money value={String(sum)} className="text-xs font-normal text-muted-foreground" />
              </h2>
              {list.length ? list.map((e) => <EventCard key={e.id} e={e} />) : <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">Không có</p>}
            </section>
          );
        })}
      </div>
      {closed.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Đã kết thúc, huỷ hoặc không chốt được</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{closed.map((e) => <EventCard key={e.id} e={e} />)}</div>
        </section>
      )}
    </div>
  );
}

async function DiaryView({ pid, from }: { pid: string; from: string }) {
  const to = addDays(from, 6);
  const d = await api<Diary>(`/properties/${pid}/function-diary?from=${from}&to=${to}`);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const nav = (f: string) => `/mice?property=${pid}&tab=diary&from=${f}`;
  if (!d.spaces.length) return <EmptyState title="Cơ sở chưa có không gian sự kiện" description="Quản lý cơ sở thêm phòng họp, sảnh tiệc, bãi cỏ ở tab Không gian." action={<Link className={ui.ghost} href={`/mice?property=${pid}&tab=spaces`}>Mở tab Không gian</Link>} />;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{dmy(from)} đến {dmy(to)}</p>
        <span className="flex gap-1">
          <Link aria-label="Lùi 7 ngày" className={buttonVariants({ variant: 'outline', size: 'icon' })} href={nav(addDays(from, -7))}><ChevronLeft className="size-4" /></Link>
          <Link aria-label="Tới 7 ngày" className={buttonVariants({ variant: 'outline', size: 'icon' })} href={nav(addDays(from, 7))}><ChevronRight className="size-4" /></Link>
        </span>
      </div>
      <div className="scroll-table -mx-4 overflow-x-auto border-y bg-card sm:mx-0 sm:rounded-xl sm:border">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-muted/60">
              <th className="sticky left-0 z-10 bg-muted p-2 text-left font-medium">Không gian</th>
              {days.map((day) => (
                <th key={day} className={cn('min-w-32 p-1.5 font-normal', ['T7', 'CN'].includes(weekday(day)) && 'bg-secondary')}>
                  <div className="text-2xs text-muted-foreground">{weekday(day)}</div>
                  <div className="tabular-nums">{dmHeader(day)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.spaces.map((s) => (
              <tr key={s.id} className="border-t align-top">
                <th className="sticky left-0 z-10 max-w-[8rem] bg-card p-2 text-left font-medium">{s.name}</th>
                {days.map((day) => (
                  <td key={day} className="border-l p-1">
                    <div className="space-y-1">
                      {d.sessions.filter((x) => x.spaceId === s.id && x.date === day).map((x) => (
                        <Link key={x.id} href={`/mice/${x.event.id}`} className={cn('block rounded-md border px-1.5 py-1 leading-tight', x.event.status === 'DEFINITE' || x.event.status === 'COMPLETED' ? 'border-primary/30 bg-primary/10' : x.holdsSpace ? 'border-warning/40 bg-warning/10' : 'border-dashed border-border bg-card')}>
                          <div className="font-medium tabular-nums">{x.start}–{x.end}</div>
                          <div className="truncate">{x.event.name}</div>
                          <div className="text-2xs text-muted-foreground">{x.pax} khách · {SETUP_LABEL[x.setup]}</div>
                        </Link>
                      ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        <li className="flex items-center gap-2"><span className="h-3 w-5 rounded-sm border border-primary/30 bg-primary/10" />Đã chốt</li>
        <li className="flex items-center gap-2"><span className="h-3 w-5 rounded-sm border border-warning/40 bg-warning/10" />Giữ chỗ</li>
        <li className="flex items-center gap-2"><span className="h-3 w-5 rounded-sm border border-dashed border-border bg-card" />Mới hỏi, chưa giữ không gian</li>
      </ul>
    </div>
  );
}

async function Spaces({ pid }: { pid: string }) {
  const spaces = await api<FunctionSpace[]>(`/properties/${pid}/function-spaces`);
  if (!spaces.length) return <EmptyState title="Chưa có không gian sự kiện" />;
  return (
    <div className="space-y-3">
      <Alert variant="info">Sức chứa và giá thuê đang là dữ liệu mẫu. Kinh doanh gửi số liệu thật để cập nhật.</Alert>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {spaces.map((s) => (
          <li key={s.id} className={cn('rounded-xl border bg-card p-4', !s.isActive && 'opacity-60')}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs text-muted-foreground">{s.code}{s.areaM2 ? ` · ${s.areaM2} m²` : ''}{s.outdoor ? ' · ngoài trời' : ''}</div>
                <div className="font-medium">{s.name}</div>
              </div>
              {!s.isActive && <StatusBadge status="CLOSED" label="Ngừng dùng" />}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              {Object.entries(s.capacity).map(([k, v]) => (
                <div key={k} className="flex justify-between"><dt className="text-muted-foreground">{SETUP_LABEL[k as keyof typeof SETUP_LABEL]}</dt><dd className="tabular-nums">{v}</dd></div>
              ))}
            </dl>
            <div className="mt-3 flex justify-between border-t pt-2 text-sm">
              <span className="text-muted-foreground">Nửa ngày / cả ngày</span>
              <span><Money value={s.halfDayRate} /> / <Money value={s.fullDayRate} /></span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
