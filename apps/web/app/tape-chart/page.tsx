import Link from 'next/link';
import { type Grid, type NightState, type Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PropertyChips, propertyStyle } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Ô đêm: có khách = màu của cơ sở (truyền vào), các trạng thái khác dùng token. */
const STATE: Record<NightState, { cls: string; label: string }> = {
  FREE: { cls: 'bg-card', label: 'Trống' },
  OCCUPIED: { cls: 'text-white', label: 'Có khách' },
  VIRTUAL_BLOCK: { cls: 'bg-[repeating-linear-gradient(45deg,hsl(var(--muted)),hsl(var(--muted))_4px,hsl(var(--card))_4px,hsl(var(--card))_8px)]', label: 'Khoá do bán nguyên căn' },
  LINKED_UNAVAILABLE: { cls: 'bg-warning/15', label: 'Nguyên căn không bán được (phòng con đã có khách)' },
  OUT_OF_ORDER: { cls: 'bg-room-ooo/20', label: 'Hỏng, không bán' },
};
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export default async function TapeChart({ searchParams }: { searchParams: { property?: string; from?: string } }) {
  const properties = await api<Property[]>('/properties').catch(() => [] as Property[]);
  const pid = searchParams.property ?? properties.find((p) => p.kind !== 'SPA')?.id ?? 'LE_BOUTIQUE';
  const prop = properties.find((p) => p.id === pid);
  const from = searchParams.from ?? prop?.businessDate.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const to = addDays(from, 14);
  const bd = prop?.businessDate.slice(0, 10);
  const ps = propertyStyle(pid);
  const grid = await api<Grid>(`/properties/${pid}/grid?from=${from}&to=${to}`).catch(() => null);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Lịch phòng</h1>
          <p className="text-sm text-muted-foreground">{dmy(from)} đến {dmy(addDays(to, -1))}</p>
        </div>
        <span className="flex gap-1">
          <Link aria-label="Lùi 7 ngày" className={buttonVariants({ variant: 'outline', size: 'icon' })} href={`/tape-chart?property=${pid}&from=${addDays(from, -7)}`}><ChevronLeft className="size-4" /></Link>
          <Link className={cn(buttonVariants({ variant: 'outline' }), 'hidden sm:inline-flex')} href={`/tape-chart?property=${pid}`}>Hôm nay</Link>
          <Link aria-label="Tới 7 ngày" className={buttonVariants({ variant: 'outline', size: 'icon' })} href={`/tape-chart?property=${pid}&from=${addDays(from, 7)}`}><ChevronRight className="size-4" /></Link>
        </span>
      </div>
      <PropertyChips items={properties.filter((p) => p.kind !== 'SPA')} active={pid} href={(id) => `/tape-chart?property=${id}&from=${from}`} />
      {!grid ? (
        <Alert variant="destructive">Không tải được lịch phòng. Kiểm tra máy chủ API đang chạy rồi tải lại trang.</Alert>
      ) : (
        <div className="scroll-table -mx-4 overflow-x-auto border-y bg-card sm:mx-0 sm:rounded-xl sm:border">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-muted/60">
                <th className="sticky left-0 z-10 bg-muted p-2 text-left font-medium">Phòng</th>
                {grid.rooms[0]?.nights.map((n) => {
                  const wd = new Date(n.date + 'T00:00:00Z').getUTCDay();
                  return (
                    <th key={n.date} className={cn('min-w-12 p-1.5 font-normal sm:min-w-16', (wd === 0 || wd === 6) && 'bg-secondary', n.date === bd && 'text-primary')}>
                      <div className="text-2xs text-muted-foreground">{WD[wd]}</div>
                      <div className={cn('tabular-nums', n.date === bd && 'font-semibold')}>{n.date.slice(8)}/{n.date.slice(5, 7)}</div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {grid.rooms.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <th className={cn('sticky left-0 z-10 max-w-[7.5rem] truncate border-l-4 bg-card p-2 text-left font-medium sm:max-w-none', ps.border, r.kind === 'VILLA_ROOM' && 'pl-5 font-normal')}>
                    <span className="tabular-nums">{r.number}</span> <span className="hidden font-normal text-muted-foreground sm:inline">{r.roomType.name}</span>
                  </th>
                  {r.nights.map((n) => (
                    <td key={n.date} title={STATE[n.state].label + (n.reservation ? ` · ${n.reservation.code} · ${n.reservation.guest}` : '')} className={cn('h-11 border-l border-border px-1 text-center text-2xs font-medium sm:h-9 sm:text-xs', STATE[n.state].cls, n.state === 'OCCUPIED' && ps.dot)}>
                      {n.reservation && n.state === 'OCCUPIED' ? n.reservation.guest.split(' ').slice(-1)[0].replace(/[()]/g, '') : ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        {Object.entries(STATE).map(([k, v]) => (
          <li key={k} className="flex items-center gap-2"><span className={cn('inline-block h-3 w-5 rounded-sm border border-border', v.cls, k === 'OCCUPIED' && ps.dot)} />{v.label}</li>
        ))}
      </ul>
    </div>
  );
}
