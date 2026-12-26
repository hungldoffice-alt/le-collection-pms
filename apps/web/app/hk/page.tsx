import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import type { HkBoard, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { hasPermAt } from '@/lib/perm';
import { AutoRefresh, RoomCard } from './room-card';
import { AutomationNotices } from '@/components/pms/automation-notices';
import { socketTicket } from './actions';
import { NewWorkAlert } from '@/components/pms/chime';
import { AssignLink } from './assign/assign-link';
import { CheckoutInspections, type PendingInspection } from './checkout-inspections';
import { cookies } from 'next/headers';
import type { HkStaff } from '@/lib/api';
import { HkDesk } from './desk';
import { HK_VIEW_COOKIE } from './desk-prefs';
import { ui } from '@/lib/ui';

/**
 * Buồng phòng. Điện thoại, máy tính bảng dọc (dưới 1024px): phòng cần dọn xếp theo ưu tiên, bấm một chạm để đổi trạng thái.
 * Máy tính (từ 1024px, 13/12/2026): bản web toàn màn hình trong desk.tsx (sơ đồ theo tầng / bảng, ngăn chi tiết, chọn nhiều phòng).
 */
const FILTERS = ['DIRTY', 'CLEANING', 'CLEAN', 'INSPECTED', 'REQUEST'] as const;

export default async function HkPage(
  props0: { searchParams: Promise<{ property?: string; all?: string; status?: string }> }
) {
  const searchParams = await props0.searchParams;
  const me = await api<Me>('/auth/me');
  const props = await api<Property[]>('/properties');
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const onlyMine = searchParams.all !== '1';
  const board = await api<HkBoard>(`/properties/${pid}/housekeeping${onlyMine ? '?mine=1' : ''}`);
  const canInspect = me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && ['HOUSEKEEPING', 'MANAGER', 'ADMIN'].includes(r.role));
  const canLost = hasPermAt(me, 'HK.LOSTFOUND', pid);
  const canCharge = hasPermAt(me, 'HK.CHECKOUT.INSPECT', pid);
  const canCheck = hasPermAt(me, 'HK.ROOMCHECK', pid);
  const [inspections, staff] = await Promise.all([
    api<PendingInspection[]>(`/properties/${pid}/checkout-inspections`).catch(() => [] as PendingInspection[]),
    // Danh sách nhân viên để giao phòng ngay trên bản web: chỉ tải khi có quyền phân công
    hasPermAt(me, 'HK.ASSIGN', pid) ? api<HkStaff[]>(`/properties/${pid}/housekeeping/staff`).catch(() => [] as HkStaff[]) : Promise.resolve([] as HkStaff[]),
  ]);
  const view = (await cookies()).get(HK_VIEW_COOKIE)?.value === 'table' ? 'table' : 'grid';
  const filter = FILTERS.find((f) => f === searchParams.status);
  const deskFilter = searchParams.status === 'OOO' ? 'OOO' : filter ?? null;
  const q = (o: Record<string, string>) => '?' + new URLSearchParams({ property: pid, ...(onlyMine ? {} : { all: '1' }), ...(filter ? { status: filter } : {}), ...o }).toString();
  // Lọc theo ô thống kê (bấm lại để bỏ lọc); "Khách yêu cầu" = phòng có yêu cầu đang mở
  const asked = board.rooms.filter((r) => r.requests?.length).length;
  const shown = board.rooms.filter((r) => !filter || (filter === 'REQUEST' ? !!r.requests?.length : r.hkStatus === filter));
  const tile = (f: (typeof FILTERS)[number]) => {
    const p = new URLSearchParams({ property: pid, ...(onlyMine ? {} : { all: '1' }), ...(filter === f ? {} : { status: f }) });
    return `/hk?${p.toString()}`;
  };

  return (
    <div className="mx-auto max-w-md space-y-4 lg:max-w-none">
      <AutoRefresh propertyId={pid} />
      <AutomationNotices propertyId={pid} departments={['HK']} ticket={socketTicket} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-0.5">
          <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Buồng phòng</h1>
          <p className="text-sm text-muted-foreground">Ngày kinh doanh {board.businessDate.split('-').reverse().join('/')}</p>
        </div>
        {/* Điện thoại: nút xếp một hàng dưới tiêu đề thay vì cột bên phải đẩy nội dung xuống */}
        <div className="flex flex-wrap items-center gap-2 lg:flex-row-reverse lg:gap-3">
        <AssignLink propertyId={pid} />
        <Link href={`/hk/minibar?property=${pid}`} className="inline-flex h-11 items-center rounded-full border bg-card px-4 text-sm font-medium">Ghi minibar</Link>
        <NewWorkAlert compact scope="hk" ids={board.rooms.filter((r) => r.hkStatus === 'DIRTY').map((r) => r.id)} resetKey={`${pid}|${onlyMine ? 'mine' : 'all'}`} label="Có {n} phòng mới cần dọn" />
        </div>
      </div>
      <CheckoutInspections pid={pid} items={inspections} canCharge={canCharge} />
      {mine.length > 1 && (
        <PropertyChips items={mine} active={pid} href={(id) => `/hk?property=${id}${onlyMine ? '' : '&all=1'}`} />
      )}
      {/* Máy tính: bản web */}
      <div className="hidden lg:block">
        <HkDesk key={`${pid}|${onlyMine ? 'mine' : 'all'}`} board={board} propertyId={pid} onlyMine={onlyMine} initialView={view} initialFilter={deskFilter} staff={staff} canInspect={canInspect} canLost={canLost} canCheck={canCheck} />
      </div>
      {/* Điện thoại: giữ nguyên danh sách thẻ */}
      <div className="space-y-4 lg:hidden">
      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        {([['DIRTY', 'Bẩn', board.summary.dirty, 'text-room-dirty'], ['CLEANING', 'Đang dọn', board.summary.cleaning, 'text-warning'], ['CLEAN', 'Sạch', board.summary.clean, 'text-room-clean'], ['INSPECTED', 'Đã kiểm', board.summary.inspected, 'text-room-inspected']] as const).map(([f, k, v, c]) => (
          <Link key={f} href={tile(f)} aria-pressed={filter === f} className={cn('rounded-xl border bg-card px-1 py-2', filter === f && 'border-primary ring-1 ring-primary')}>
            <div className={cn('text-xl font-semibold tabular-nums', c)}>{v}</div>
            <div className="text-muted-foreground">{k}</div>
          </Link>
        ))}
      </div>
      {(asked > 0 || filter) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {asked > 0 && <Link href={tile('REQUEST')} aria-pressed={filter === 'REQUEST'} className={cn('inline-flex h-11 items-center rounded-full border px-4', filter === 'REQUEST' ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}>Khách yêu cầu: {asked} phòng</Link>}
          {filter && <Link href={`/hk?${new URLSearchParams({ property: pid, ...(onlyMine ? {} : { all: '1' }) })}`} className={ui.link}>Bỏ lọc</Link>}
        </div>
      )}
      {shown.length === 0 && filter ? <EmptyState title="Không có phòng nào ở mục này" /> : board.rooms.length === 0 ? <EmptyState title={onlyMine ? 'Hôm nay chưa có phòng nào giao cho bạn' : 'Không có phòng cần xử lý'} description={onlyMine ? 'Xem tất cả phòng để nhận thêm việc, hoặc báo trưởng bộ phận phân công.' : undefined} action={onlyMine ? <Link href={`/hk?property=${pid}&all=1`} className={ui.ghost}>Xem tất cả phòng</Link> : undefined} /> : (
        <ul className="space-y-3">
          {shown.map((r) => <RoomCard key={r.id} r={r} canInspect={canInspect} propertyId={pid} canLost={canLost} canCheck={canCheck} precleanMode={board.precleanMode} />)}
        </ul>
      )}
      {/* Chuyển phạm vi ở đáy màn hình: vùng ngón cái */}
      <div className="fixed inset-x-0 bottom-[calc(var(--lc-bottom-nav)+env(safe-area-inset-bottom))] z-30 border-t bg-card/95 px-4 py-2 backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0">
        <div className="mx-auto grid max-w-md grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm font-medium">
          <Link href={`/hk?property=${pid}`} aria-current={onlyMine ? 'page' : undefined} className={cn('flex h-11 items-center justify-center rounded-lg', onlyMine ? 'bg-card shadow-sm' : 'text-muted-foreground')}>Phòng của tôi</Link>
          <Link href={q({ all: '1' })} aria-current={!onlyMine ? 'page' : undefined} className={cn('flex h-11 items-center justify-center rounded-lg', !onlyMine ? 'bg-card shadow-sm' : 'text-muted-foreground')}>Tất cả phòng</Link>
        </div>
      </div>
      </div>
    </div>
  );
}
