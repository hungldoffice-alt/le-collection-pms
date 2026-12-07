import Link from 'next/link';
import { vnd, type Employee, type Me, type Property, type ScGrade, type ScPeriod, type ScPeriodRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { EmployeeForm, EmployeeStatus, NewPeriod, PeriodTable } from './sc-client';

const thisMonth = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);

/** Chia quỹ phí phục vụ 5% theo tháng và hồ sơ nhân viên của từng cơ sở. */
export default async function ScPage({ searchParams }: { searchParams: { property?: string; period?: string; tab?: string } }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const allowed = props.filter((p) => global || me.roles.some((r) => r.propertyId === p.id && ['MANAGER', 'ACCOUNTANT'].includes(r.role)));
  const pid = searchParams.property ?? allowed[0]?.id;
  if (!pid) return <p>Chỉ quản lý và kế toán xem được phần này.</p>;
  const canEdit = me.roles.some((r) => r.role === 'ADMIN' || (r.role === 'MANAGER' && (r.propertyId === null || r.propertyId === pid)));
  const tab = searchParams.tab === 'staff' ? 'staff' : 'sc';
  const base = `/sc?property=${pid}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {allowed.map((p) => (
          <Link key={p.id} href={`/sc?property=${p.id}${tab === 'staff' ? '&tab=staff' : ''}`} className={cn('rounded-full border px-3 py-1 text-xs', p.id === pid ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{p.name}</Link>
        ))}
      </div>
      <div className="flex gap-2 border-b border-border">
        <Link href={base} className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium', tab === 'sc' ? 'border-brand' : 'border-transparent text-muted-foreground')}>Chia quỹ phí phục vụ</Link>
        <Link href={`${base}&tab=staff`} className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium', tab === 'staff' ? 'border-brand' : 'border-transparent text-muted-foreground')}>Nhân viên</Link>
      </div>
      {tab === 'sc' ? <ScTab pid={pid} periodId={searchParams.period} canEdit={canEdit} /> : <StaffTab pid={pid} canEdit={canEdit} />}
    </div>
  );
}

async function ScTab({ pid, periodId, canEdit }: { pid: string; periodId?: string; canEdit: boolean }) {
  const periods = await api<ScPeriodRow[]>(`/properties/${pid}/sc-periods`);
  const sel = periodId ?? periods[0]?.id;
  const period = sel ? await api<ScPeriod>(`/sc-periods/${sel}`) : null;
  return (
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <aside className="space-y-3">
        {canEdit && <NewPeriod propertyId={pid} defaultMonth={thisMonth()} />}
        <ul className="space-y-1 text-sm">
          {periods.map((p) => (
            <li key={p.id}>
              <Link href={`/sc?property=${pid}&period=${p.id}`} className={cn('flex justify-between rounded-md px-3 py-2', p.id === sel ? 'bg-brand text-brand-fg' : 'hover:bg-muted')}>
                <span>Tháng {p.month.split('-').reverse().join('/')}</span>
                <span className="text-xs opacity-80">{p.status === 'APPROVED' ? 'Đã duyệt' : 'Nháp'}</span>
              </Link>
            </li>
          ))}
          {periods.length === 0 && <li className="text-muted-foreground">Chưa có kỳ chia nào.</li>}
        </ul>
      </aside>
      {period ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-xl font-semibold">Quỹ phí phục vụ tháng {period.month.split('-').reverse().join('/')}</h1>
            <a href={`/sc/${period.id}/export.csv`} className="rounded-md border border-border px-3 py-1.5 text-sm">Xuất file lương (CSV)</a>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Phí phục vụ đã chốt sổ', vnd(period.collected) + ' ₫'],
              [`Giữ lại ${period.retainBp / 100}%`, vnd(period.retained) + ' ₫'],
              ['Đem chia', vnd(period.pool) + ' ₫'],
              ['Trạng thái', period.status === 'APPROVED' ? `Đã duyệt · ${period.approvedBy}` : 'Nháp, chưa khoá'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-muted p-3">
                <div className="text-xs text-muted-foreground">{k}</div>
                <div className="text-lg font-semibold">{v}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Quỹ chỉ tính các ngày đã chạy Night Audit. Điểm = hệ số bậc × ngày công × KPI; tiền = quỹ × điểm ÷ tổng điểm, làm tròn để tổng khớp từng đồng. Bút toán chi: Nợ 3388 / Có 334.</p>
          <PeriodTable period={period} canEdit={canEdit && period.status === 'DRAFT'} />
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">Tạo kỳ chia cho tháng cần tính.</p>
      )}
    </div>
  );
}

async function StaffTab({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const [employees, grades] = await Promise.all([api<Employee[]>(`/properties/${pid}/employees`), api<ScGrade[]>('/sc-grades')]);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b border-border"><th className="py-2">Mã</th><th>Họ tên</th><th>Bộ phận</th><th>Chức danh</th><th>Bậc (hệ số)</th><th>Vào làm</th><th>Trạng thái</th></tr>
        </thead>
        <tbody>
          {employees.map((e) => (
            <tr key={e.id} className="border-b border-border">
              <td className="py-2 font-mono text-xs">{e.code}</td>
              <td>{e.fullName}</td>
              <td>{e.department}</td>
              <td>{e.position}</td>
              <td>{e.grade.code} ({(e.grade.coefBp / 10000).toFixed(1)})</td>
              <td>{e.startDate.slice(0, 10).split('-').reverse().join('/')}</td>
              <td>{canEdit ? <EmployeeStatus id={e.id} status={e.status} /> : e.status}</td>
            </tr>
          ))}
          {employees.length === 0 && <tr><td colSpan={7} className="py-4 text-muted-foreground">Chưa có nhân viên.</td></tr>}
        </tbody>
      </table>
      {canEdit && <EmployeeForm propertyId={pid} grades={grades} />}
    </div>
  );
}
