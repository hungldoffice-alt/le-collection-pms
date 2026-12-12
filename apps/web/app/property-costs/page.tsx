import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { money } from '@/lib/format';
import { fmtDate } from '@lc/shared';
import { AckAlert, InterCompanyForm, LeaseForm, ReadingForm } from './forms';

type Lease = { id: string; lessor: string; contractNo: string | null; startDate: string; endDate: string; monthlyRent: string; currentRent: string; escalationBp: number; escalationEveryMonths: number; nextEscalation: string | null; depositAmount: string; depositPaidOn: string | null; monthsLeft: number; expiringSoon: boolean };
type Reading = { id: string; meter: string; meterCode: string; readingDate: string; reading: string; usage: string | null; unitCost: string | null; amount: string | null };
const d = (s: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '');
const METER: Record<string, string> = { ELECTRIC: 'Điện', WATER: 'Nước', GAS: 'Gas', FUEL: 'Dầu' };
type UtilityAlert = { id: string; meter: string; meterCode: string; periodFrom: string; periodTo: string; usage: string; roomNights: number; perUnit: string; baseline: string; increasePct: string; basis: 'ORN' | 'DAY' };

/** Phase 26: thuê mặt bằng, chỉ số điện nước, phân bổ nội bộ giữa các cơ sở. Kế toán, quản lý. */
export default async function PropertyCostsPage({ searchParams }: { searchParams: { property?: string } }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const fin = (pid: string | null) => me.roles.some((r) => (r.role === 'ADMIN' || r.role === 'ACCOUNTANT' || r.role === 'MANAGER') && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => fin(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Chỉ kế toán, quản lý xem được chi phí cơ sở" />;
  const [leases, readings, alerts] = await Promise.all([api<Lease[]>(`/properties/${pid}/leases`), api<Reading[]>(`/properties/${pid}/utility-readings`), api<UtilityAlert[]>(`/properties/${pid}/utility-alerts`).catch(() => [] as UtilityAlert[])]);
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Chi phí cơ sở" description="Hợp đồng thuê mặt bằng (mốc tăng giá, tiền cọc), chỉ số điện nước, phân bổ chi phí nội bộ. Lãi lỗ toàn chuỗi xem ở Báo cáo, mục Lãi lỗ toàn chuỗi theo cơ sở." />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/property-costs?property=${id}`} />}
      <section className="space-y-2">
        <h2 className="font-medium">Hợp đồng thuê</h2>
        {leases.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có hợp đồng thuê (cơ sở sở hữu thì bỏ qua).</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {leases.map((l) => (
              <li key={l.id} className="p-3">
                <div className="font-medium">{l.lessor}{l.contractNo ? `, HĐ ${l.contractNo}` : ''}: {d(l.startDate)} đến {d(l.endDate)}{l.expiringSoon && <span className="ml-2 text-warning">còn {l.monthsLeft} tháng</span>}</div>
                <div className="text-muted-foreground">Tiền thuê hiện tại {money(l.currentRent)}/tháng (gốc {money(l.monthlyRent)}{l.escalationBp ? `, tăng ${l.escalationBp / 100}% mỗi ${l.escalationEveryMonths} tháng` : ''}){l.nextEscalation ? `. Lần tăng tới ${d(l.nextEscalation)}` : ''}. Cọc {money(l.depositAmount)}{l.depositPaidOn ? ` ngày ${d(l.depositPaidOn)}` : ''}.</div>
              </li>
            ))}
          </ul>
        )}
        <LeaseForm pid={pid} />
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Chỉ số điện, nước</h2>
        {alerts.length > 0 && (
          <div className="space-y-2 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm">
            <div className="font-medium">Tiêu thụ tăng bất thường, cần kỹ thuật kiểm tra</div>
            <ul className="space-y-3">
              {alerts.map((a) => (
                <li key={a.id} className="space-y-1">
                  <div>{METER[a.meter] ?? a.meter} {a.meterCode}, {fmtDate(a.periodFrom)} đến {fmtDate(a.periodTo)}: {Number(a.perUnit).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} {a.basis === 'ORN' ? `mỗi đêm phòng có khách (${a.roomNights} đêm)` : 'mỗi ngày (không có khách)'}, trung bình trước đó {Number(a.baseline).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}, tăng {Number(a.increasePct).toFixed(0)}%.</div>
                  <AckAlert id={a.id} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <ReadingForm pid={pid} />
        {readings.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th>Loại</th><th>Đồng hồ</th><th>Ngày</th><th className="text-right">Chỉ số</th><th className="text-right">Tiêu thụ</th><th className="text-right">Thành tiền</th></tr></thead>
            <tbody>{readings.slice(0, 60).map((r) => <tr key={r.id} className="border-t border-border"><td>{METER[r.meter] ?? r.meter}</td><td>{r.meterCode}</td><td>{d(r.readingDate)}</td><td className="text-right">{r.reading}</td><td className="text-right">{r.usage ?? 'mốc mới'}</td><td className="text-right">{r.amount ? money(r.amount) : ''}</td></tr>)}</tbody>
          </table>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Phân bổ chi phí nội bộ</h2>
        <p className="text-sm text-muted-foreground">Cơ sở này làm dịch vụ cho cơ sở chị em (giặt là, nước...): ghi chi phí cho cơ sở nhận, doanh thu cho cơ sở cung cấp. Báo cáo lãi lỗ toàn chuỗi tự loại trừ để không cộng hai lần.</p>
        <InterCompanyForm props={mine.map((p) => ({ id: p.id, name: p.name }))} />
      </section>
    </div>
  );
}
