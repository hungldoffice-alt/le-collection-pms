import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { HkBoard, HkCreditWeight, HkRoomCheckSettings, HkStaff, Me, Property } from '@/lib/api';
import { hasPermAt } from '@/lib/perm';
import { AutoRefresh } from '../room-card';
import { CreditWeights } from './credit-weights';
import { RoomCheckSettings } from './room-check-settings';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { AssignClient } from './assign-client';

/**
 * Phân công buồng phòng (học từ ASTA): sơ đồ phòng theo ưu tiên, lọc theo nhân viên, chọn nhiều phòng rồi giao,
 * hoặc chia đều phòng cần dọn chưa giao cho các nhân viên đang có ít việc nhất.
 */
export default async function HkAssignPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Tài khoản chưa được gán cơ sở nào" />;
  let board: HkBoard | null = null;
  let staff: HkStaff[] = [];
  let weights: HkCreditWeight[] = [];
  let rc: HkRoomCheckSettings | null = null;
  let err = '';
  try {
    [board, staff, weights, rc] = await Promise.all([
      api<HkBoard>(`/properties/${pid}/housekeeping`),
      api<HkStaff[]>(`/properties/${pid}/housekeeping/staff`),
      api<HkCreditWeight[]>(`/properties/${pid}/housekeeping/credits`).catch(() => [] as HkCreditWeight[]),
      api<HkRoomCheckSettings>(`/properties/${pid}/hk/settings`).catch(() => null),
    ]);
  } catch (e) {
    err = e instanceof ApiError ? (Array.isArray(e.message) ? e.message.join(', ') : e.message) : 'Không tải được buồng phòng';
  }
  return (
    <div className="space-y-4">
      <Link href={`/hk?property=${pid}&all=1`} className="inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Buồng phòng</Link>
      <PageHeader title="Phân công buồng phòng" description={board ? `Ngày kinh doanh ${board.businessDate.split('-').reverse().join('/')} · chạm phòng để chọn, rồi giao cho nhân viên` : undefined} />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/hk/assign?property=${id}`} />}
      {err && <Alert variant="destructive" title="Không tải được">{err}</Alert>}
      <AutoRefresh propertyId={pid} />
      {board && <AssignClient propertyId={pid} rooms={board.rooms} staff={staff} />}
      {weights.length > 0 && <CreditWeights key={pid} propertyId={pid} items={weights} canEdit={hasPermAt(me, 'HK.CREDIT', pid)} />}
      {rc && <RoomCheckSettings key={`rc-${pid}`} s={rc} canEdit={hasPermAt(me, 'HK.ROOMCHECK.CONFIG', pid)} />}
    </div>
  );
}
