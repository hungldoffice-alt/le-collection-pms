import { hasRooms } from '@lc/shared';
import type { BookingCatalog, Property, RatePlan } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { dmy } from '@/lib/format';
import { NewReservationForm } from './form';

/** Tạo đặt phòng hoặc nhận khách vãng lai. Mở từ lịch phòng thì điền sẵn phòng và ngày. */
export default async function NewReservation(
  props: { searchParams: Promise<{ property?: string; room?: string; checkIn?: string; checkOut?: string; walkIn?: string }> }
) {
  const sp = await props.searchParams;
  const properties = (await api<Property[]>('/properties').catch(() => [] as Property[])).filter((p) => hasRooms(p.kind));
  const prop = properties.find((p) => p.id === sp.property) ?? properties[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  const bd = prop.businessDate.slice(0, 10);
  const walkIn = sp.walkIn === '1';
  const cat = await api<BookingCatalog>(`/properties/${prop.id}/booking-catalog`).catch(() => (({
    propertyId: prop.id,
    sources: [],
    segments: [],
    agents: []
  }) as BookingCatalog));
  const plans = await api<RatePlan[]>(`/properties/${prop.id}/rate-plans`).catch(() => [] as RatePlan[]);
  const owners = (await api<{ id: string; ownerName: string; roomNumbers: string[]; isActive: boolean }[]>(`/properties/${prop.id}/owner-contracts`).catch(() => [])).filter((o) => o.isActive);
  const valid = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  const checkIn = walkIn ? bd : valid(sp.checkIn) && sp.checkIn! >= bd ? sp.checkIn! : bd;
  return (
    <div className="space-y-4 pb-24 sm:pb-0">
      <PageHeader title={walkIn ? 'Khách vãng lai' : 'Đặt phòng mới'} meta={`${prop.name} · ngày kinh doanh ${dmy(bd)}`} description={walkIn ? 'Tạo đặt phòng và nhận phòng ngay hôm nay.' : 'Chọn ngày, tìm phòng trống, chọn phòng và nhập thông tin khách.'} />
      <PropertyChips items={properties} active={prop.id} href={(id) => `/reservations/new?property=${id}${walkIn ? '&walkIn=1' : ''}`} />
      <NewReservationForm
        key={prop.id + (sp.room ?? '') + checkIn}
        propertyId={prop.id}
        businessDate={bd}
        walkIn={walkIn}
        catalog={cat}
        plans={plans}
        owners={owners}
        initial={{ checkIn, checkOut: valid(sp.checkOut) && sp.checkOut! > checkIn ? sp.checkOut! : undefined, roomId: sp.room }}
      />
    </div>
  );
}
