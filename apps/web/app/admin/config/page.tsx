import { hasRooms } from '@lc/shared';
import { hasPermAt } from '@/lib/perm';
import type { Me, Property, RoomConfig } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Badge } from '@/components/ui/badge';
import { EmptyState, Money, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { AddRoom, InactiveBadge, RoomChip, RoomTypeArchive, RoomTypeDialog } from './config-client';
import { cn } from '@/lib/utils';

/** Cấu hình phòng: hạng phòng (giá công bố, sức chứa, giường phụ) và danh sách phòng. Quản lý có quyền SYS.CONFIG sửa được. */
export default async function ConfigPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const chain = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasRooms(p.kind) && (chain || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'ADMIN'].includes(r.role))));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  const cfg = pid
    ? await api<RoomConfig>(`/properties/${pid}/config/rooms`).catch((e) => {
        if (e instanceof ApiError && e.status === 403) return null;
        throw e;
      })
    : null;
  const admin = me.roles.some((r) => r.role === 'ADMIN');
  const canEdit = admin || hasPermAt(me, 'SYS.CONFIG.ROOM', pid);

  return (
    <div className="space-y-5">
      <PageHeader title="Cấu hình phòng" description="Hạng phòng, giá công bố và danh sách phòng. Mọi thay đổi được ghi vào Nhật ký hệ thống." add={cfg && canEdit && cfg.roomTypes.length > 0 ? <RoomTypeDialog propertyId={pid!} /> : undefined} />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/admin/config?property=${id}`} />}
      {!cfg ? (
        <EmptyState title="Không xem được cấu hình cơ sở này" description="Cần vai trò quản lý tại cơ sở." />
      ) : cfg.roomTypes.length === 0 ? (
        <EmptyState title="Cơ sở chưa có hạng phòng" description="Thêm hạng phòng trước, sau đó thêm phòng vào từng hạng." action={canEdit ? <RoomTypeDialog propertyId={pid!} /> : undefined} />
      ) : (
        <ul className="space-y-3">
          {cfg.roomTypes.map((t) => {
            const inactive = t.rooms.filter((r) => !r.isActive).length;
            return (
              <li key={t.id} className={cn('space-y-3 rounded-xl border bg-card p-4', t.isActive === false && 'opacity-60')}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">{t.code}</span>
                      <h2 className="font-semibold">{t.name}</h2>
                      {!t.isSellable && <Badge variant="outline">Nội bộ</Badge>}
                      {t.isActive === false && <Badge variant="outline">Đã lưu trữ</Badge>}
                      <InactiveBadge n={inactive} />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      <Money value={t.baseRate} /> ₫ mỗi đêm, tối đa {t.maxAdults} người lớn{t.maxChildren != null && `, ${t.maxChildren} trẻ em`}{t.extraBedRate !== '0' ? <>, giường phụ <Money value={t.extraBedRate} /> ₫</> : ''}. {t.rooms.length - inactive} phòng đang dùng.
                    </p>
                  </div>
                  {canEdit && <span className="flex items-start gap-2"><RoomTypeArchive id={t.id} active={t.isActive !== false} code={t.code} /><RoomTypeDialog propertyId={pid!} type={t} /></span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {t.rooms.map((r) => (canEdit ? <RoomChip key={r.id} room={r} types={cfg.roomTypes} /> : <span key={r.id} className="inline-flex h-11 min-w-14 items-center justify-center rounded-md border px-3 text-sm tabular-nums">{r.number}</span>))}
                </div>
                {canEdit && t.isActive !== false && <AddRoom propertyId={pid!} roomTypeId={t.id} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
