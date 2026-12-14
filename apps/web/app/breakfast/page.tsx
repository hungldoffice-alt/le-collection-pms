import { hasRooms } from '@lc/shared';
import type { BreakfastList, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { dmy } from '@/lib/format';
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
  return (
    <div className="space-y-4">
      <PageHeader title="Soát ăn sáng" meta={`${prop.name} · sáng ${dmy(date)}`} description="Khách ở đêm hôm trước với mã giá kèm ăn sáng được ăn theo số khách của đặt phòng. Khách thêm hoặc giá chỉ phòng được tính vào folio phòng." />
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/breakfast?property=${id}`} />
      <BreakfastBoard list={list} yesterday={addDays(bd, -1)} />
    </div>
  );
}
