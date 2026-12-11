import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import type { HkBoard, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { AutoRefresh, RoomCard } from './room-card';
import { NewWorkAlert } from '@/components/pms/chime';
import { AssignLink } from './assign/assign-link';

/** Màn hình buồng phòng cho điện thoại: phòng cần dọn xếp theo ưu tiên, bấm một chạm để đổi trạng thái. */
export default async function HkPage({ searchParams }: { searchParams: { property?: string; all?: string } }) {
  const me = await api<Me>('/auth/me');
  const props = await api<Property[]>('/properties');
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const onlyMine = searchParams.all !== '1';
  const board = await api<HkBoard>(`/properties/${pid}/housekeeping${onlyMine ? '?mine=1' : ''}`);
  const canInspect = me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && ['HOUSEKEEPING', 'MANAGER', 'ADMIN'].includes(r.role));
  const q = (o: Record<string, string>) => '?' + new URLSearchParams({ property: pid, ...(onlyMine ? {} : { all: '1' }), ...o }).toString();

  return (
    <div className="mx-auto max-w-md space-y-4">
      <AutoRefresh />
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Buồng phòng</h1>
          <p className="text-sm text-muted-foreground">Ngày kinh doanh {board.businessDate.split('-').reverse().join('/')}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
        <AssignLink propertyId={pid} />
        <NewWorkAlert scope="hk" ids={board.rooms.filter((r) => r.hkStatus === 'DIRTY').map((r) => r.id)} resetKey={`${pid}|${onlyMine ? 'mine' : 'all'}`} label="Có {n} phòng mới cần dọn" />
        </div>
      </div>
      {mine.length > 1 && (
        <PropertyChips items={mine} active={pid} href={(id) => `/hk?property=${id}${onlyMine ? '' : '&all=1'}`} />
      )}
      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        {([['Bẩn', board.summary.dirty, 'text-room-dirty'], ['Đang dọn', board.summary.cleaning, 'text-warning'], ['Sạch', board.summary.clean, 'text-room-clean'], ['Đã kiểm', board.summary.inspected, 'text-room-inspected']] as const).map(([k, v, c]) => (
          <div key={k} className="rounded-xl border bg-card px-1 py-2">
            <div className={cn('text-xl font-semibold tabular-nums', c)}>{v}</div>
            <div className="text-muted-foreground">{k}</div>
          </div>
        ))}
      </div>
      {board.rooms.length === 0 ? <EmptyState title={onlyMine ? 'Hôm nay chưa có phòng nào giao cho bạn' : 'Không có phòng cần xử lý'} description={onlyMine ? 'Xem tất cả phòng để nhận thêm việc, hoặc báo trưởng bộ phận phân công.' : undefined} /> : (
        <ul className="space-y-3">
          {board.rooms.map((r) => <RoomCard key={r.id} r={r} canInspect={canInspect} />)}
        </ul>
      )}
      {/* Chuyển phạm vi ở đáy màn hình: vùng ngón cái */}
      <div className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-30 border-t bg-card/95 px-4 py-2 backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0">
        <div className="mx-auto grid max-w-md grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm font-medium">
          <Link href={`/hk?property=${pid}`} aria-current={onlyMine ? 'page' : undefined} className={cn('flex h-11 items-center justify-center rounded-lg sm:h-9', onlyMine ? 'bg-card shadow-sm' : 'text-muted-foreground')}>Phòng của tôi</Link>
          <Link href={q({ all: '1' })} aria-current={!onlyMine ? 'page' : undefined} className={cn('flex h-11 items-center justify-center rounded-lg sm:h-9', !onlyMine ? 'bg-card shadow-sm' : 'text-muted-foreground')}>Tất cả phòng</Link>
        </div>
      </div>
    </div>
  );
}
