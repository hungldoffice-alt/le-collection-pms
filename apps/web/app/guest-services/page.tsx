import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import type { LostItem, Me, Property, ServiceTasks } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, Money, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { LinkTabs } from '@/components/ui/link-tabs';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { LostCloseForm, LostForm, TaskButtons } from './services-client';

const TABS = [['tasks', 'Việc dịch vụ hôm nay'], ['lost', 'Đồ thất lạc']] as const;
const LOST_STATUS: Record<string, string> = { HELD: 'Đang giữ', RETURNED: 'Đã trả khách', DISPOSED: 'Đã thanh lý' };
const time = (s: string) => new Date(s).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });

/** Dịch vụ đặc biệt cần chuẩn bị trong ngày (hoa, bánh, trái cây…) và sổ đồ thất lạc. */
export default async function GuestServicesPage({ searchParams }: { searchParams: { property?: string; tab?: string; status?: string } }) {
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
      <PageHeader title="Dịch vụ khách" meta={`${prop.name} · ngày kinh doanh ${dmy(prop.businessDate)}`} />
      <PropertyChips items={allowed} active={prop.id} href={(id) => href(tab, id)} />
      <LinkTabs items={TABS.map(([k, label]) => ({ key: k, label, href: href(k) }))} active={tab} />
      {tab === 'tasks' ? <Tasks pid={prop.id} /> : <Lost pid={prop.id} status={searchParams.status} isManager={isManager} />}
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
            <Link className="underline" href={`/reservations/${x.reservation.id}`}>{x.reservation.code}</Link> · {x.reservation.guest.fullName}
            {x.service.price !== '0' && <> · <Money value={(BigInt(x.service.price) * BigInt(x.quantity)).toString()} /></>}
          </div>
          {x.note && <p className="text-sm">{x.note}</p>}
          {x.status === 'DONE' ? <p className="text-xs text-success">Đã xong{x.doneBy && ` · ${x.doneBy}`}{x.doneAt && ` · ${time(x.doneAt)}`}</p> : <TaskButtons id={x.id} resId={x.reservation.id} checkedIn={x.reservation.status === 'CHECKED_IN'} />}
        </li>
      ))}
    </ul>
  );
}

async function Lost({ pid, status, isManager }: { pid: string; status?: string; isManager: boolean }) {
  const st = status && ['HELD', 'RETURNED', 'DISPOSED'].includes(status) ? status : 'HELD';
  const items = await api<LostItem[]>(`/properties/${pid}/lost-items?status=${st}`);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-3">
        <div className="flex gap-2 text-sm">
          {Object.entries(LOST_STATUS).map(([k, v]) => (
            <Link key={k} href={`/guest-services?property=${pid}&tab=lost&status=${k}`} className={cn('rounded-full border px-3 py-1', st === k ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}>{v}</Link>
          ))}
        </div>
        {items.length === 0 ? <EmptyState title="Không có đồ nào ở mục này" /> : (
          <ul className="space-y-3">
            {items.map((it) => (
              <li key={it.id} className="space-y-1.5 rounded-xl border bg-card p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{it.description}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{it.itemNo}</span>
                </div>
                <div className="text-muted-foreground">
                  Nhặt ở {it.location}{it.roomNumber && ` (phòng ${it.roomNumber})`} · {time(it.foundAt)} · {it.foundBy}
                  {it.storedAt && ` · cất tại ${it.storedAt}`}
                  {it.guestName && ` · có thể của ${it.guestName}`}
                </div>
                {it.status !== 'HELD' && <p>{LOST_STATUS[it.status]}{it.returnedTo && ` cho ${it.returnedTo}`}{it.closedAt && ` · ${time(it.closedAt)}`}{it.closeNote && ` · ${it.closeNote}`}</p>}
                {it.status === 'HELD' && <LostCloseForm id={it.id} canDispose={isManager} />}
              </li>
            ))}
          </ul>
        )}
      </div>
      <LostForm propertyId={pid} />
    </div>
  );
}
