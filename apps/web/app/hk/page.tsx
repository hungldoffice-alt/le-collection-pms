import Link from 'next/link';
import type { HkBoard, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { AutoRefresh, RoomCard } from './room-card';

/** Màn hình buồng phòng cho điện thoại: phòng cần dọn xếp theo ưu tiên, bấm một chạm để đổi trạng thái. */
export default async function HkPage({ searchParams }: { searchParams: { property?: string; all?: string } }) {
  const me = await api<Me>('/auth/me');
  const props = await api<Property[]>('/properties');
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => p.kind !== 'SPA' && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = searchParams.property ?? mine[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const onlyMine = searchParams.all !== '1';
  const board = await api<HkBoard>(`/properties/${pid}/housekeeping${onlyMine ? '?mine=1' : ''}`);
  const canInspect = me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && ['HOUSEKEEPING', 'MANAGER', 'ADMIN'].includes(r.role));
  const q = (o: Record<string, string>) => '?' + new URLSearchParams({ property: pid, ...(onlyMine ? {} : { all: '1' }), ...o }).toString();

  return (
    <div className="mx-auto max-w-md space-y-4">
      <AutoRefresh />
      <div className="flex items-baseline justify-between">
        <h1 className="text-xl font-semibold">Buồng phòng</h1>
        <span className="text-sm text-muted-foreground">{board.businessDate.split('-').reverse().join('/')}</span>
      </div>
      {mine.length > 1 && (
        <div className="flex flex-wrap gap-2 text-xs">
          {mine.map((p) => (
            <Link key={p.id} href={`/hk?property=${p.id}${onlyMine ? '' : '&all=1'}`} className={cn('rounded-full border px-3 py-1', p.id === pid ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{p.name}</Link>
          ))}
        </div>
      )}
      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        {[['Bẩn', board.summary.dirty], ['Đang dọn', board.summary.cleaning], ['Sạch', board.summary.clean], ['Đã kiểm', board.summary.inspected]].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-muted p-2"><div className="text-lg font-semibold">{v}</div>{k}</div>
        ))}
      </div>
      <div className="flex gap-2 text-sm">
        <Link href={`/hk?property=${pid}`} className={cn('flex-1 rounded-md border px-3 py-2 text-center', onlyMine ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Phòng của tôi</Link>
        <Link href={q({ all: '1' })} className={cn('flex-1 rounded-md border px-3 py-2 text-center', !onlyMine ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Tất cả phòng</Link>
      </div>
      {board.rooms.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có phòng nào được phân công cho bạn hôm nay.</p> : (
        <ul className="space-y-3">
          {board.rooms.map((r) => <RoomCard key={r.id} r={r} canInspect={canInspect} />)}
        </ul>
      )}
    </div>
  );
}
