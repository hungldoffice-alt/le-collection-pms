import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { AckHr, BudgetCell, NewBudget, ScanButton } from './headcount-client';
import { ui } from '@/lib/ui';

type Row = { department: string; approved: number | null; active: number; over: number; updatedBy: string | null };
type Alert = { id: string; kind: string; title: string; department: string | null; createdAt: string; ackAt: string | null; ackBy: string | null };
const KIND: Record<string, string> = {
  CONTRACT_EXPIRY: 'Hợp đồng sắp hết hạn', HEADCOUNT_OVER: 'Vượt định biên', SI_MISSING: 'Chưa đăng ký BHXH', LABOR_DEVIATION: 'Xếp ca lệch dự báo', KEY_ROLE_COVERAGE: 'Vị trí then chốt thiếu người',
  PREOPENING_HIRING_GAP: 'Tuyển dụng khai trương còn thiếu', HSE_CERT_EXPIRING: 'Giấy sức khoẻ / chứng chỉ sắp hết hạn', HSE_CERT_MISSING: 'Thiếu giấy sức khoẻ / ATTP', SAFETY_COVERAGE_GAP: 'Ca thiếu người trực an toàn',
  SAFETY_DRILL_DUE: 'Đến hạn diễn tập', SDS_REVIEW_DUE: 'Phiếu an toàn hoá chất cần bản mới', PPE_DUE: 'Đồ bảo hộ cần cấp / thay', HSE_ACTION_OVERDUE: 'Hành động khắc phục quá hạn', SAFETY_INCIDENT_SERIOUS: 'Tai nạn lao động nặng',
};

/** Phase 66: định biên theo bộ phận, cảnh báo hợp đồng sắp hết hạn / vượt định biên / chưa BHXH */
export default async function HeadcountPage(props0: { searchParams: Promise<{ p?: string; property?: string; all?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'HR.HEADCOUNT', p.id) || hasPermAt(me, 'HR.EMPLOYEE', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, nhân sự xem được định biên" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const edit = hasPermAt(me, 'HR.HEADCOUNT', pid);
  const [rows, alerts] = await Promise.all([api<Row[]>(`/properties/${pid}/headcount`), api<Alert[]>(`/properties/${pid}/hr-alerts${searchParams.all ? '?all=1' : ''}`)]);
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Định biên nhân sự" description="Số người được duyệt cho từng bộ phận so với số đang trong biên chế (gồm nghỉ phép, tạm đình chỉ). Hệ thống báo trước 30 ngày khi hợp đồng sắp hết hạn, khi bộ phận vượt định biên và khi nhân viên đi làm quá 30 ngày chưa đăng ký BHXH." />
      <FilterForm className="flex items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
      </FilterForm>
      <section className="space-y-2">
        <h2 className="font-medium">Định biên</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="py-1">Bộ phận</th><th className="text-right">Đang có</th><th>Định biên</th><th className="text-right">Vượt</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.department} className={cn('border-t border-border', r.over > 0 && 'text-destructive')}>
                <td className="py-1">{r.department}</td>
                <td className="text-right tabular-nums">{r.active}</td>
                <td>{edit ? <BudgetCell pid={pid} department={r.department} approved={r.approved} /> : r.approved ?? 'Chưa khai'}</td>
                <td className="text-right tabular-nums">{r.over || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {edit && <NewBudget pid={pid} />}
      </section>
      <section className="space-y-2">
        <div className="flex items-center gap-3">
          <h2 className="font-medium">Cảnh báo {searchParams.all ? '' : 'chưa xử lý'}</h2>
          {edit && <ScanButton pid={pid} />}
          <a className="text-sm text-primary underline-offset-2 hover:underline" href={`/hr/headcount?property=${pid}${searchParams.all ? '' : '&all=1'}`}>{searchParams.all ? 'Chỉ chưa xử lý' : 'Xem tất cả'}</a>
        </div>
        {alerts.length === 0 ? <p className={ui.empty}>Không có cảnh báo.</p> : (
          <ul className="space-y-1 text-sm">
            {alerts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 border-t border-border py-1">
                <span className="font-medium">{KIND[a.kind] ?? a.kind}</span>
                <span>{a.title}</span>
                <span className="text-xs text-muted-foreground">{fmtDateTime(a.createdAt)}</span>
                {a.ackAt ? <span className="text-xs text-muted-foreground">Đã xử lý: {a.ackBy}</span> : edit && <AckHr pid={pid} id={a.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
