import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { DateInput } from '@/components/pms/date-input';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { EcoOptInForm } from './eco-client';

type Esg = {
  period: { from: string; to: string };
  config: { bottlesPerWaterUnit: number; gridKgCo2PerKwh: number };
  occupancy: { roomNights: number; guestNights: number };
  energy: { kwh: number; kwhPerGuestNight: number | null; kwhPerOccRoom: number | null; co2Kg: number | null };
  water: { m3: number; m3PerGuestNight: number | null; litresPerGuestNight: number | null };
  plastic: { batches: number; waterOutput: number; bottlesAvoided: number; batchesWithoutFactor: number; factorMissing: boolean };
  ecoOptIn: { linenReuse: number; skipService: number; optInRate: number | null; savedWaterL: number; savedKwh: number; estimated: boolean };
};
type OptIns = { night: string; items: { id: string; kind: string; reservation?: string; rooms: string[]; createdBy: string | null }[] };
const n = (v: number | null, d = 2) => (v === null ? '–' : v.toLocaleString('vi-VN', { maximumFractionDigits: d }));

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

/** Phase 75: phát triển bền vững theo cơ sở: điện, nước mỗi đêm khách, chai nhựa tránh được, khách chọn sống xanh */
export default async function EsgPage(
  props0: { searchParams: Promise<{ p?: string; property?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SM.ESG', p.id) || hasPermAt(me, 'HK.ECO', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, kinh doanh (báo cáo) và buồng phòng, lễ tân (ghi lựa chọn của khách) dùng trang này" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.from ?? '') ? searchParams.from! : `${today.slice(0, 7)}-01`;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.to ?? '') ? searchParams.to! : today;
  const canRep = hasPermAt(me, 'SM.ESG', pid);
  const canEco = hasPermAt(me, 'HK.ECO', pid);
  const [rep, opt, inHouse] = await Promise.all([
    canRep ? api<Esg>(`/properties/${pid}/esg?from=${from}&to=${to}`) : Promise.resolve(null),
    api<OptIns>(`/properties/${pid}/eco-opt-ins`).catch(() => null),
    canEco ? api<{ id: string; code: string; rooms: string[]; guest: string }[]>(`/properties/${pid}/eco-opt-ins/in-house`).catch(() => []) : Promise.resolve([]),
  ]);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Phát triển bền vững" description="Số liệu lấy từ chỉ số đồng hồ điện nước, mẻ nước đóng chai của xưởng và đêm khách thực tế. Phần tiết kiệm nhờ khách chọn sống xanh chỉ ước tính khi đã đặt hệ số quy đổi (ESG_* trong cấu hình máy chủ)." />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        {canRep && <><DateInput aria-label="Từ ngày" name="from" defaultValue={from} className="rounded-md border border-border bg-background px-2 py-1" /><DateInput aria-label="Đến ngày" name="to" defaultValue={to} className="rounded-md border border-border bg-background px-2 py-1" /></>}
      </FilterForm>
      {rep && (
        <section className="space-y-3">
          <h2 className="font-medium">Kỳ {fmtDate(rep.period.from)} – {fmtDate(rep.period.to)}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Đêm khách" value={n(rep.occupancy.guestNights, 1)} sub={`${rep.occupancy.roomNights} phòng-đêm`} />
            <Stat label="Điện mỗi đêm khách" value={`${n(rep.energy.kwhPerGuestNight)} kWh`} sub={`Tổng ${n(rep.energy.kwh, 0)} kWh${rep.energy.co2Kg !== null ? `, khoảng ${n(rep.energy.co2Kg, 0)} kg CO₂` : ''}`} />
            <Stat label="Nước mỗi đêm khách" value={`${n(rep.water.litresPerGuestNight, 0)} lít`} sub={`Tổng ${n(rep.water.m3, 1)} m³`} />
            <Stat label="Chai nhựa tránh được" value={n(rep.plastic.bottlesAvoided, 0)} sub={rep.plastic.factorMissing ? `${rep.plastic.batchesWithoutFactor} mẻ chưa khai số chai / đơn vị` : `${rep.plastic.batches} mẻ nước đóng chai`} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Khách dùng lại khăn, ga" value={`${rep.ecoOptIn.linenReuse} đêm`} />
            <Stat label="Khách bỏ dọn phòng" value={`${rep.ecoOptIn.skipService} đêm`} sub={rep.ecoOptIn.optInRate !== null ? `Tỷ lệ ${n(rep.ecoOptIn.optInRate * 100, 1)}% phòng-đêm` : undefined} />
            <Stat label="Tiết kiệm ước tính" value={rep.ecoOptIn.estimated ? `${n(rep.ecoOptIn.savedWaterL, 0)} lít, ${n(rep.ecoOptIn.savedKwh, 0)} kWh` : 'Chưa đặt hệ số'} />
          </div>
        </section>
      )}
      {canEco && (
        <section className="space-y-2">
          <h2 className="font-medium">Ghi lựa chọn sống xanh của khách (đêm {opt ? fmtDate(opt.night) : ''})</h2>
          <EcoOptInForm pid={pid} inHouse={inHouse} />
          {opt && opt.items.length > 0 && (
            <ul className="divide-y divide-border text-sm">{opt.items.map((i) => <li key={i.id} className="py-1">{i.rooms.join(', ')} · {i.kind === 'LINEN_REUSE' ? 'Dùng lại khăn, ga' : 'Không dọn phòng'} · {i.createdBy}</li>)}</ul>
          )}
        </section>
      )}
    </div>
  );
}
