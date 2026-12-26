import { hasOutlets } from '@lc/shared';
import Link from 'next/link';
import type { FnbOutlet, KitchenBoard, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { STATION_VI } from '../fnb/labels';
import { AutoRefresh, Leftover, TicketCard } from './client';
import { AutomationNotices } from '@/components/pms/automation-notices';
import { socketTicket } from '../requests/actions';
import { NewWorkAlert } from '@/components/pms/chime';
import { ui } from '@/lib/ui';

/** Màn hình bếp, bar (KDS): phiếu chưa xong theo khu chế biến, cũ nhất lên trước, tự làm mới. */
export default async function KitchenPage(
  props0: { searchParams: Promise<{ property?: string; station?: string; outlet?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasOutlets(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const station = searchParams.station && STATION_VI[searchParams.station] ? searchParams.station : undefined;
  const outlets = await api<FnbOutlet[]>(`/properties/${pid}/fnb/outlets`);
  const outlet = outlets.find((o) => o.id === searchParams.outlet)?.id;
  const qs = new URLSearchParams({ ...(station ? { station } : {}), ...(outlet ? { outletId: outlet } : {}) }).toString();
  const board = await api<KitchenBoard>(`/properties/${pid}/kitchen${qs ? `?${qs}` : ''}`);
  const href = (p: { station?: string; outlet?: string }) => {
    const q = new URLSearchParams({ property: pid, ...((p.station ?? station) ? { station: (p.station ?? station)! } : {}), ...((p.outlet ?? outlet) ? { outlet: (p.outlet ?? outlet)! } : {}) });
    if (p.station === '') q.delete('station');
    if (p.outlet === '') q.delete('outlet');
    return `/kitchen?${q}`;
  };
  const total = Object.values(board.stations).reduce((a, n) => a + n, 0);

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Màn hình bếp, bar <span className="font-sans text-base font-normal text-muted-foreground">· {total} phiếu chờ</span></h1>
      <AutoRefresh seconds={15} />
      <AutomationNotices propertyId={pid} departments={['FNB']} ticket={socketTicket} />
      <NewWorkAlert scope="kitchen" ids={board.tickets.map((t) => t.id)} resetKey={`${pid}|${station ?? ''}|${outlet ?? ''}`} label="Có {n} phiếu mới" />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/kitchen?property=${id}`} />}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={href({ station: '' })} className={cn('rounded-full border px-3 py-1.5 text-sm', !station ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Tất cả ({total})</Link>
        {Object.entries(STATION_VI).map(([k, l]) => (
          <Link key={k} href={href({ station: k })} className={cn('rounded-full border px-3 py-1.5 text-sm', station === k ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{l} ({board.stations[k] ?? 0})</Link>
        ))}
        {outlets.length > 1 && (
          <span className="ml-auto flex flex-wrap gap-2 text-sm">
            <Link href={href({ outlet: '' })} aria-current={!outlet ? 'page' : undefined} className={ui.chip}>Mọi điểm bán</Link>
            {outlets.map((o) => <Link key={o.id} href={href({ outlet: o.id })} aria-current={outlet === o.id ? 'page' : undefined} className={ui.chip}>{o.name}</Link>)}
          </span>
        )}
      </div>
      {board.tickets.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-muted-foreground">Không còn phiếu nào chờ ra món.</div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-3">
          {board.tickets.map((t) => <TicketCard key={t.id} t={t} />)}
        </div>
      )}
      {board.left.length > 0 && <Leftover propertyId={pid} tickets={board.left} />}
    </div>
  );
}
