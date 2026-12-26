import Link from 'next/link';
import { hasRooms } from '@lc/shared';
import type { BreakfastList, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { dmy } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { BreakfastBoard } from './board';

const addDays = (s: string, n: number) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Soát ăn sáng tại nhà hàng: theo phòng, đối chiếu tiêu chuẩn của mã giá, khách thêm tính vào phòng */
export default async function BreakfastPage(props0: { searchParams: Promise<{ property?: string; date?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  const bd = prop.businessDate.slice(0, 10);
  const date = searchParams.date === addDays(bd, -1) ? searchParams.date : bd;
  const list = await api<BreakfastList>(`/properties/${prop.id}/breakfast?date=${date}`);
  const other = `/breakfast?property=${prop.id}${date === bd ? `&date=${addDays(bd, -1)}` : ''}`;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Soát ăn sáng"
        description={`Sáng ${dmy(date)}, ${list.totals.rooms} phòng, ${list.totals.entitled ? `đã phục vụ ${Math.max(0, list.totals.served - list.totals.extra)} trên ${list.totals.entitled} suất có sẵn` : 'không phòng nào kèm ăn sáng'}${list.totals.extra ? `, ${list.totals.extra} suất tính thêm tiền` : ''}`}
        actionsFrom="sm"
        actions={<Link className={ui.ghost} href={other}>{date === bd ? 'Xem sáng hôm qua' : 'Về sáng nay'}</Link>}
      />
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/breakfast?property=${id}`} />
      <BreakfastBoard list={list} />
      <Link className={cn(ui.ghost, 'w-full sm:hidden')} href={other}>{date === bd ? 'Xem sáng hôm qua' : 'Về sáng nay'}</Link>
    </div>
  );
}
