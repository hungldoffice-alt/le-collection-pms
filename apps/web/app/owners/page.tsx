import { fmtDate } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { PrintButton } from '@/components/pms/print-button';
import { loadPrintHeader, PrintLetterhead, SignatureBlock } from '@/components/pms/print-document';
import { money } from '@/lib/format';
import { OwnerContractForm, type OwnerContract } from './form';

type Settlement = {
  month: string; ownerNet: string; note: string;
  stats: { soldNights: number; propertyNights: number; ownerNights: number; ownerStays: number; freeNightsUsedThisYear: number; annualFreeNights: number };
  lines: { key: string; label: string; amount: string }[];
};

const thisMonth = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7);

/** Phase 41: hợp đồng chủ sở hữu (condotel, phòng gửi bán), hạn mức tự ở, quyết toán chia doanh thu theo tháng */
export default async function OwnersPage(
  props0: { searchParams: Promise<{ property?: string; contract?: string; month?: string; edit?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const fin = (pid: string | null) => me.roles.some((r) => ['ADMIN', 'ACCOUNTANT', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => fin(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Chỉ kế toán, quản lý xem được hợp đồng chủ sở hữu" />;
  const contracts = await api<OwnerContract[]>(`/properties/${pid}/owner-contracts`);
  const sel = contracts.find((c) => c.id === searchParams.contract);
  const month = /^\d{4}-\d{2}$/.test(searchParams.month ?? '') ? searchParams.month! : thisMonth();
  const st = sel ? await api<Settlement>(`/owner-contracts/${sel.id}/settlement?month=${month}`).catch(() => null) : null;
  const head = st ? await loadPrintHeader(pid) : null;
  const href = (q: Record<string, string>) => `/owners?${new URLSearchParams({ property: pid, ...q })}`;
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Chủ sở hữu, quyết toán" description="Hợp đồng với chủ căn hộ / phòng gửi khai thác: phí quản lý, quỹ FF&E, đêm tự ở miễn phí, ngày cấm tự ở. Quyết toán tháng chỉ có số tổng hợp, không có thông tin khách." />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/owners?property=${id}`} />}
      {contracts.length === 0 ? <p className="text-sm text-muted-foreground">Cơ sở này chưa có hợp đồng chủ sở hữu.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {contracts.map((c) => (
            <li key={c.id} className="space-y-1 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{c.ownerName}</span>
                {c.contractNo && <span className="text-muted-foreground">HĐ {c.contractNo}</span>}
                {!c.isActive && <span className="rounded bg-secondary px-1.5 text-xs">Ngừng</span>}
                <a className="ml-auto text-primary underline-offset-2 hover:underline" href={href({ contract: c.id, month })}>Quyết toán</a>
                <a className="text-primary underline-offset-2 hover:underline" href={href({ edit: c.id })}>Sửa</a>
              </div>
              <div className="text-muted-foreground">
                {fmtDate(c.startDate)} đến {c.endDate ? fmtDate(c.endDate) : 'không thời hạn'}. Phòng: {c.roomNumbers.length ? c.roomNumbers.join(', ') : 'cả cơ sở'}.
                Phí quản lý {c.mgmtFeeBp / 100}%, FF&amp;E {c.ffeReserveBp / 100}%, tự ở {c.annualFreeNights} đêm/năm{Number(c.turnoverFee) ? `, phí dọn ${money(c.turnoverFee)}/lượt` : ''}.
                {c.blackoutDates.length > 0 && ` Cấm tự ở: ${c.blackoutDates.map((b) => `${fmtDate(b.from)}–${fmtDate(b.to)}`).join('; ')}.`}
              </div>
              {searchParams.edit === c.id && <OwnerContractForm pid={pid} c={c} />}
            </li>
          ))}
        </ul>
      )}
      {sel && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-end gap-2 print:hidden">
            <h2 className="font-medium">Quyết toán {sel.ownerName}</h2>
            <form className="ml-auto flex items-end gap-2" action="/owners">
              <input type="hidden" name="property" value={pid} />
              <input type="hidden" name="contract" value={sel.id} />
              <label className="text-xs">Tháng (yyyy-mm)<input className="h-9 rounded-md border border-input bg-background px-2 text-sm" name="month" defaultValue={month} pattern="\d{4}-\d{2}" /></label>
              <button className="h-9 rounded-md border border-input px-3 text-sm">Xem</button>
              <PrintButton />
            </form>
          </div>
          {!st ? <p className="text-sm text-destructive">Không tính được quyết toán tháng này.</p> : (
            <div className="rounded-lg border border-border p-3 text-sm print:border-0">
              <div className="hidden print:block">{head && <PrintLetterhead data={head} propertyId={pid} />}</div>
              <div className="mb-2 font-medium">Quyết toán chủ sở hữu {sel.ownerName}{sel.contractNo ? ` (HĐ ${sel.contractNo})` : ''}, tháng {month.slice(5)}/{month.slice(0, 4)}</div>
              <table className="w-full">
                <tbody>
                  {st.lines.map((l) => <tr key={l.key} className="border-t border-border"><td className="py-1">{l.label}</td><td className="text-right tabular-nums">{money(l.amount)}</td></tr>)}
                  <tr className="border-t-2 border-border font-semibold"><td className="py-1">Chủ sở hữu nhận</td><td className="text-right tabular-nums">{money(st.ownerNet)}</td></tr>
                </tbody>
              </table>
              <p className="mt-2 text-muted-foreground">
                Đêm bán {st.stats.soldNights}/{st.stats.propertyNights} đêm phòng. Chủ tự ở {st.stats.ownerNights} đêm ({st.stats.ownerStays} lượt); đã dùng {st.stats.freeNightsUsedThisYear}/{st.stats.annualFreeNights} đêm miễn phí năm nay.
              </p>
              {st.note && <p className="text-xs text-muted-foreground">{st.note}</p>}
              <div className="hidden print:block"><SignatureBlock roles={['Người lập', 'Kế toán trưởng', 'Chủ sở hữu']} /></div>
            </div>
          )}
        </section>
      )}
      <section className="space-y-2 print:hidden">
        <h2 className="font-medium">Thêm hợp đồng</h2>
        <OwnerContractForm pid={pid} />
      </section>
    </div>
  );
}
