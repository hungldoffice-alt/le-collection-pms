import { FilterForm } from '@/components/pms/filter-form';
import { DateInput } from '@/components/pms/date-input';
import { hasRooms } from '@lc/shared';
import type { Me, Property, RateCalendar } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { dmy } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { RateGrid } from './grid';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (s: string, n: number) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Lịch giá và giới hạn bán (rate grid): phòng còn, giá theo mã giá, ngừng bán, CTA/CTD, số đêm tối thiểu */
export default async function RevenuePage(
  props0: { searchParams: Promise<{ property?: string; from?: string; days?: string; plan?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const prop = allowed.find((p) => p.id === searchParams.property) ?? allowed[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  const bd = prop.businessDate.slice(0, 10);
  const from = searchParams.from && DATE.test(searchParams.from) ? searchParams.from : bd;
  const days = searchParams.days === '30' ? 30 : 14;
  const q = new URLSearchParams({ from, days: String(days), ...(searchParams.plan ? { ratePlanId: searchParams.plan } : {}) });
  const cal = await api<RateCalendar>(`/properties/${prop.id}/rate-calendar?${q.toString()}`).catch(() => api<RateCalendar>(`/properties/${prop.id}/rate-calendar?from=${from}&days=${days}`));
  const canEdit = me.roles.some((r) => r.role === 'ADMIN' || (['MANAGER', 'SALES'].includes(r.role) && (r.propertyId === null || r.propertyId === prop.id)));
  const link = (o: Record<string, string>) => `/revenue?${new URLSearchParams({ property: prop.id, from, days: String(days), ...(cal.ratePlanId ? { plan: cal.ratePlanId } : {}), ...o }).toString()}`;

  // Rà giao diện 13/12: cảnh báo chênh giá OTA (Phase 110) hiện ngay trên lịch giá; không có quyền RM.PARITY thì bỏ qua
  const parity = await api<{ id: string; diffBp: number; status: string }[]>(`/properties/${prop.id}/parity/alerts`).then((x) => x.filter((a) => a.status === 'OPEN' && a.diffBp > 0), () => [] as { id: string; diffBp: number }[]);
  return (
    <div className="space-y-4">
      <PageHeader title="Lịch giá, giới hạn bán" meta={`${prop.name} · ngày kinh doanh ${dmy(bd)}`} description="Số phòng còn bán, giá mỗi đêm (đã gồm phí phục vụ và VAT) và giới hạn bán theo ngày. Đặt phòng online bị chặn khi vi phạm giới hạn; lễ tân vẫn tạo được nhưng thấy cảnh báo." />
      <PropertyChips items={allowed} active={prop.id} href={(id) => `/revenue?property=${id}`} />
      {parity.length > 0 && (
        <Alert variant="warning" title={`${parity.length} cảnh báo: OTA đang rẻ hơn giá đặt trực tiếp`}>
          Chênh nhiều nhất {Math.max(...parity.map((a) => a.diffBp)) / 100}%. <Link className="font-medium underline underline-offset-2" href={`/revenue/parity?property=${prop.id}`}>Xem bảng so giá</Link> để chỉnh giá web hoặc báo đối tác.
        </Alert>
      )}
      <FilterForm className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="property" value={prop.id} />
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Từ ngày<DateInput name="from" defaultValue={from} className={cn(ui.input, "w-40")} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Số ngày
          <select name="days" defaultValue={String(days)} className={cn(ui.input, 'w-28')}><option value="14">14 ngày</option><option value="30">30 ngày</option></select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Giá theo
          <select name="plan" defaultValue={cal.ratePlanId ?? ''} className={cn(ui.input, "w-64 max-w-full")}>
            <option value="">Giá công bố của hạng phòng</option>
            {cal.ratePlans.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <a className={ui.small} href={link({ from: addDays(from, -days) })}>← Trước</a>
          <a className={ui.small} href={link({ from: bd })}>Hôm nay</a>
          <a className={ui.small} href={link({ from: addDays(from, days) })}>Sau →</a>
          <a className={ui.small} href={`/reports?key=rate-suggestions&propertyId=${prop.id}&from=${from}&to=${addDays(from, days - 1)}`}>Gợi ý giá</a>
          <a className={ui.small} href={`/reports?key=rate-history&propertyId=${prop.id}`}>Lịch sử đổi giá</a>
        </div>
      </FilterForm>
      {cal.roomTypes.length === 0 ? (
        <EmptyState title="Cơ sở chưa có hạng phòng đang bán" description="Thêm hạng phòng và phòng ở Cấu hình phòng." action={me.roles.some((r) => ['ADMIN', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === prop.id)) ? <Link className={ui.ghost} href={`/admin/config?property=${prop.id}`}>Mở Cấu hình phòng</Link> : undefined} />
      ) : (
        <RateGrid cal={cal} canEdit={canEdit} />
      )}
    </div>
  );
}
