import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm } from '@/components/pms/filter-form';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { money } from '@/lib/format';
import { fmtDate, fmtMonth } from '@lc/shared';
import { hasPermAt } from '@/lib/perm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { AckAlert, InterCompanyForm, LeaseForm, ReadingForm } from './forms';
import { AccrueButton, LeaseActions } from './lease';

type Lease = {
  id: string; lessor: string; contractNo: string | null; startDate: string; endDate: string; monthlyRent: string; currentRent: string; escalationBp: number; escalationEveryMonths: number; nextEscalation: string | null;
  depositAmount: string; depositPaidOn: string | null; monthsLeft: number; expiringSoon: boolean; isActive: boolean;
  // Phase 127
  rentFreeUntil: string | null; rentFreeNow: boolean; stepSchedule: { afterMonths: number; increaseBp: number }[]; revenueShareBp: number; revenueShareThreshold: string;
  depositHeld: string; depositRefundedOn: string | null; depositRefundAmount: string | null; lastAccrual: { month: string; total: string; revenueShare: string } | null;
};
type Preview = { month: string; revenue: string; monthEnded: boolean; leases: { leaseId: string; lessor: string; contractNo: string | null; leasedDays: number; daysInMonth: number; rentFreeDays: number; baseRent: string; threshold: string; revenueShare: string; total: string; accrued: { total: string; createdAt: string } | null }[] };
type Accrual = { id: string; month: string; baseRent: string; rentFreeDays: number; revenueBasis: string; revenueShare: string; total: string; createdBy: string; createdAt: string; lease: { lessor: string; contractNo: string | null } };
const vnMonth = (back: number) => { const x = new Date(Date.now() + 7 * 3600_000); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() - back); return x.toISOString().slice(0, 7); };
type Reading = { id: string; meter: string; meterCode: string; readingDate: string; reading: string; usage: string | null; unitCost: string | null; amount: string | null };
const d = (s: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '');
const METER: Record<string, string> = { ELECTRIC: 'Điện', WATER: 'Nước', GAS: 'Gas', FUEL: 'Dầu' };
type UtilityAlert = { id: string; meter: string; meterCode: string; periodFrom: string; periodTo: string; usage: string; roomNights: number; perUnit: string; baseline: string; increasePct: string; basis: 'ORN' | 'DAY' };

/** Phase 26: thuê mặt bằng, chỉ số điện nước, phân bổ nội bộ giữa các cơ sở. Kế toán, quản lý. */
export default async function PropertyCostsPage(props0: { searchParams: Promise<{ property?: string; month?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const fin = (pid: string | null) => me.roles.some((r) => (r.role === 'ADMIN' || r.role === 'ACCOUNTANT' || r.role === 'MANAGER') && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => fin(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Chỉ kế toán, quản lý xem được chi phí cơ sở" />;
  const months = Array.from({ length: 13 }, (_, i) => vnMonth(i));
  const month = searchParams.month && months.includes(searchParams.month) ? searchParams.month : months[1];
  const [leases, readings, alerts, preview, accruals] = await Promise.all([
    api<Lease[]>(`/properties/${pid}/leases`),
    api<Reading[]>(`/properties/${pid}/utility-readings`),
    api<UtilityAlert[]>(`/properties/${pid}/utility-alerts`).catch(() => [] as UtilityAlert[]),
    api<Preview>(`/properties/${pid}/lease-accruals/preview?month=${month}`).catch(() => null),
    api<Accrual[]>(`/properties/${pid}/lease-accruals`).catch(() => [] as Accrual[]),
  ]);
  const canLease = hasPermAt(me, 'GL.LEASE', pid);
  const pending = preview?.leases.filter((l) => !l.accrued).length ?? 0;
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Chi phí cơ sở" description="Hợp đồng thuê mặt bằng (mốc tăng giá, tiền cọc), chỉ số điện nước, phân bổ chi phí nội bộ. Lãi lỗ toàn chuỗi xem ở Báo cáo, mục Lãi lỗ toàn chuỗi theo cơ sở." />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/property-costs?property=${id}`} />}
      <section className="space-y-2">
        <h2 className="font-medium">Hợp đồng thuê</h2>
        {leases.length === 0 ? <p className={ui.empty}>Chưa có hợp đồng thuê (cơ sở sở hữu thì bỏ qua).</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {leases.map((l) => (
              <li key={l.id} className="p-3">
                <div className="font-medium">{l.lessor}{l.contractNo ? `, HĐ ${l.contractNo}` : ''}: {d(l.startDate)} đến {d(l.endDate)}{l.expiringSoon && <span className="ml-2 text-warning">còn {l.monthsLeft} tháng</span>}</div>
                <div className="text-muted-foreground">
                  Tiền thuê hiện tại {money(l.currentRent)}/tháng{l.rentFreeNow ? ' (đang trong thời gian miễn tiền thuê)' : ''} (gốc {money(l.monthlyRent)}
                  {l.stepSchedule.length ? `, bậc tăng: ${l.stepSchedule.map((x) => `sau ${x.afterMonths} tháng +${x.increaseBp / 100}%`).join('; ')}` : l.escalationBp ? `, tăng ${l.escalationBp / 100}% mỗi ${l.escalationEveryMonths} tháng` : ''})
                  {l.nextEscalation ? `. Lần tăng tới ${d(l.nextEscalation)}` : ''}.
                  {l.rentFreeUntil ? ` Miễn tiền thuê đến ${d(l.rentFreeUntil)}.` : ''}
                  {l.revenueShareBp ? ` Trả thêm ${l.revenueShareBp / 100}% doanh thu thuần${l.revenueShareThreshold !== '0' ? ` phần vượt ${money(l.revenueShareThreshold)}/tháng` : ''}.` : ''}
                </div>
                <div className="text-muted-foreground">
                  Cọc {money(l.depositAmount)}{l.depositPaidOn ? ` ngày ${d(l.depositPaidOn)}` : ''}{l.depositRefundedOn ? `, đã hoàn ${money(l.depositRefundAmount ?? '0')} ngày ${d(l.depositRefundedOn)}` : ''}.
                  {l.lastAccrual ? ` Đã trích đến tháng ${fmtMonth(l.lastAccrual.month)} (${money(l.lastAccrual.total)}).` : ''}
                  {!l.isActive && <span className="ml-1 text-warning">Đã ngừng hiệu lực.</span>}
                </div>
                <LeaseActions l={l} canEdit={canLease} />
              </li>
            ))}
          </ul>
        )}
        {canLease && <AddSheet label="Thêm hợp đồng thuê"><LeaseForm pid={pid} /></AddSheet>}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Trích trước tiền thuê theo tháng</h2>
        <p className="text-sm text-muted-foreground">Sau khi tháng kết thúc, ghi chi phí thuê của tháng (Nợ 6427 / Có 335) theo số ngày thuê thực tế, bỏ ngày miễn tiền thuê, cộng phần % doanh thu. Khi nhận hoá đơn bên cho thuê, kế toán hạch toán Nợ 335 / Có 331 để không ghi chi phí hai lần.</p>
        <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="property" value={pid} />
          <select name="month" defaultValue={month} className={cn(ui.input, 'w-40')} aria-label="Tháng">
            {months.map((m) => <option key={m} value={m}>Tháng {fmtMonth(m)}</option>)}
          </select>
          {canLease && preview && <AccrueButton pid={pid} month={month} blocked={!preview.monthEnded ? 'Tháng này chưa kết thúc nên chưa trích trước được, hiện chỉ xem trước.' : pending === 0 ? 'Tháng này không còn khoản tiền thuê nào cần trích trước.' : false} />}
          {preview && !preview.monthEnded && <span className="text-xs text-muted-foreground">Tháng chưa kết thúc, chỉ xem trước.</span>}
        </FilterForm>
        {preview && (preview.leases.length === 0 ? <p className={ui.empty}>Không có hợp đồng nào tính tiền trong tháng này.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Hợp đồng</th><th className="text-right">Ngày thuê</th><th className="text-right">Ngày miễn</th><th className="text-right">Tiền cố định</th><th className="text-right">% doanh thu</th><th className="text-right">Cộng</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {preview.leases.map((l) => (
                <tr key={l.leaseId} className="border-t border-border">
                  <td className="py-1">{l.lessor}{l.contractNo ? `, HĐ ${l.contractNo}` : ''}</td>
                  <td className="text-right tabular-nums">{l.leasedDays}/{l.daysInMonth}</td>
                  <td className="text-right tabular-nums">{l.rentFreeDays || ''}</td>
                  <td className="text-right tabular-nums">{money(l.baseRent)}</td>
                  <td className="text-right tabular-nums">{l.revenueShare === '0' ? '' : money(l.revenueShare)}</td>
                  <td className="text-right font-medium tabular-nums">{money(l.accrued?.total ?? l.total)}</td>
                  <td className="text-xs">{l.accrued ? 'Đã trích' : 'Chưa trích'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ))}
        {preview && preview.revenue !== '0' && <p className="text-xs text-muted-foreground">Doanh thu thuần của cơ sở tháng {fmtMonth(month)}: {money(preview.revenue)} (dùng cho phần % doanh thu).</p>}
        {accruals.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Các tháng đã trích ({accruals.length})</summary>
            <div className="overflow-x-auto mt-2"><table className="w-full">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Tháng</th><th>Hợp đồng</th><th className="text-right">Cố định</th><th className="text-right">% doanh thu</th><th className="text-right">Cộng</th><th>Người ghi</th></tr></thead>
              <tbody>{accruals.map((a) => <tr key={a.id} className="border-t border-border"><td className="py-1">{fmtMonth(a.month)}</td><td>{a.lease.lessor}</td><td className="text-right">{money(a.baseRent)}</td><td className="text-right">{a.revenueShare === '0' ? '' : money(a.revenueShare)}</td><td className="text-right">{money(a.total)}</td><td>{a.createdBy}</td></tr>)}</tbody>
            </table></div>
          </details>
        )}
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
        <AddSheet label="Ghi chỉ số điện, nước"><ReadingForm pid={pid} /></AddSheet>
        {readings.length > 0 && (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th>Loại</th><th>Đồng hồ</th><th>Ngày</th><th className="text-right">Chỉ số</th><th className="text-right">Tiêu thụ</th><th className="text-right">Thành tiền</th></tr></thead>
            <tbody>{readings.slice(0, 60).map((r) => <tr key={r.id} className="border-t border-border"><td>{METER[r.meter] ?? r.meter}</td><td>{r.meterCode}</td><td>{d(r.readingDate)}</td><td className="text-right">{r.reading}</td><td className="text-right">{r.usage ?? 'mốc mới'}</td><td className="text-right">{r.amount ? money(r.amount) : ''}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Phân bổ chi phí nội bộ</h2>
        <p className="text-sm text-muted-foreground">Cơ sở này làm dịch vụ cho cơ sở chị em (giặt là, nước...): ghi chi phí cho cơ sở nhận, doanh thu cho cơ sở cung cấp. Báo cáo lãi lỗ toàn chuỗi tự loại trừ để không cộng hai lần.</p>
        <AddSheet label="Ghi phân bổ nội bộ"><InterCompanyForm props={mine.map((p) => ({ id: p.id, name: p.name }))} /></AddSheet>
      </section>
    </div>
  );
}
