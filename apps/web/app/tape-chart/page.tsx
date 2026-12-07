import Link from 'next/link';
import { type Grid, type NightState, type Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';

const STATE: Record<NightState, { cls: string; label: string }> = {
  FREE: { cls: 'bg-white', label: 'Trống' },
  OCCUPIED: { cls: 'bg-brand text-brand-fg', label: 'Có khách' },
  VIRTUAL_BLOCK: { cls: 'bg-[repeating-linear-gradient(45deg,#e2e8f0,#e2e8f0_4px,#f8fafc_4px,#f8fafc_8px)]', label: 'Khoá do bán nguyên căn' },
  LINKED_UNAVAILABLE: { cls: 'bg-amber-100', label: 'Nguyên căn không bán được (phòng con đã có khách)' },
  OUT_OF_ORDER: { cls: 'bg-red-200', label: 'Hỏng, không bán' },
};

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export default async function TapeChart({ searchParams }: { searchParams: { property?: string; from?: string } }) {
  const properties = await api<Property[]>('/properties').catch(() => [] as Property[]);
  const pid = searchParams.property ?? properties.find((p) => p.kind !== 'SPA')?.id ?? 'LE_BOUTIQUE';
  const prop = properties.find((p) => p.id === pid);
  const from = searchParams.from ?? prop?.businessDate.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const to = addDays(from, 14);
  const grid = await api<Grid>(`/properties/${pid}/grid?from=${from}&to=${to}`).catch(() => null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Lịch phòng</h1>
        {properties.filter((p) => p.kind !== 'SPA').map((p) => (
          <Link key={p.id} href={`/tape-chart?property=${p.id}&from=${from}`} className={cn('rounded-md border px-3 py-1 text-sm', p.id === pid ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>
            {p.name}
          </Link>
        ))}
        <span className="ml-auto flex gap-2 text-sm">
          <Link className="rounded-md border border-border px-3 py-1" href={`/tape-chart?property=${pid}&from=${addDays(from, -7)}`}>◀ 7 ngày</Link>
          <Link className="rounded-md border border-border px-3 py-1" href={`/tape-chart?property=${pid}&from=${addDays(from, 7)}`}>7 ngày ▶</Link>
        </span>
      </div>
      {!grid ? (
        <p className="text-red-700">Không tải được lịch phòng. Kiểm tra API đang chạy.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-muted">
                <th className="sticky left-0 bg-muted p-2 text-left">Phòng</th>
                {grid.rooms[0]?.nights.map((n) => (
                  <th key={n.date} className="min-w-16 p-2 font-normal">{n.date.slice(8)}/{n.date.slice(5, 7)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.rooms.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <th className={cn('sticky left-0 bg-white p-2 text-left font-medium', r.kind === 'VILLA_ROOM' && 'pl-6 font-normal')}>
                    {r.number} <span className="font-normal text-muted-foreground">{r.roomType.name}</span>
                  </th>
                  {r.nights.map((n) => (
                    <td key={n.date} title={STATE[n.state].label + (n.reservation ? ` · ${n.reservation.code} · ${n.reservation.guest}` : '')} className={cn('h-9 border-l border-border px-1 text-center', STATE[n.state].cls)}>
                      {n.reservation && n.state === 'OCCUPIED' ? n.reservation.guest.split(' ').slice(-1)[0] : ''}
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
          <li key={k} className="flex items-center gap-2"><span className={cn('inline-block h-3 w-5 border border-border', v.cls)} />{v.label}</li>
        ))}
      </ul>
    </div>
  );
}
