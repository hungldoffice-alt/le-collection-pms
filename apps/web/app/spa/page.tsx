import { type InHouseGuest, type Me, type Property, type SpaDay } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState } from '@/components/pms/layout';
import { SpaBoard } from './spa-client';

const todayVN = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/** Lịch spa trong ngày: dòng thời gian theo kỹ thuật viên, bấm ô trống để đặt; danh sách lịch hẹn để đón khách, hoàn tất và thu tiền. */
export default async function SpaPage(props0: { searchParams: Promise<{ property?: string; date?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const spas = props.filter((p) => p.kind === 'SPA' && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = spas.find((p) => p.id === searchParams.property)?.id ?? spas[0]?.id;
  if (!pid) return <EmptyState heading title="Tài khoản chưa được gán spa nào" />;
  const today = todayVN();
  const date = searchParams.date && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date) ? searchParams.date : today;
  const [day, inHouse] = await Promise.all([api<SpaDay>(`/properties/${pid}/spa/appointments?date=${date}`), api<InHouseGuest[]>(`/properties/${pid}/spa/in-house`)]);
  return <SpaBoard propertyId={pid} date={date} today={today} day={day} inHouse={inHouse} />;
}
