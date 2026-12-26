import { MonthInput } from '@/components/pms/month-input';
import { FilterForm } from '@/components/pms/filter-form';
import Link from 'next/link';
import { vnd, type Employee, type Me, type Property, type ScGrade, type ScPeriod, type ScPeriodRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { EmployeeForm, EmployeeStatus, NewPeriod, PeriodTable, TipForm, VoidTip, WeightsForm } from './sc-client';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { hasPermAt } from '@/lib/perm';
import { ui } from '@/lib/ui';
import { ExportButtons } from '@/components/pms/export-buttons';

const thisMonth = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);

/** Chia quỹ phí phục vụ 5% theo tháng và hồ sơ nhân viên của từng cơ sở. */
export default async function ScPage(
  props0: { searchParams: Promise<{ property?: string; period?: string; tab?: string; month?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  // cùng nhóm vai trò máy chủ cho xem kỳ SC, hồ sơ nhân viên (quản lý, kế toán, nhân sự); trước đây mọi vai trò toàn chuỗi đều vào được rồi gặp lỗi 403
  const VIEW = ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'HR'];
  const allowed = props.filter((p) => me.roles.some((r) => VIEW.includes(r.role) && (r.propertyId === null || r.propertyId === p.id)));
  const pid = allowed.find((p) => p.id === searchParams.property)?.id ?? allowed[0]?.id;
  if (!pid) return <p>Chỉ quản lý, kế toán và nhân sự xem được phần này.</p>;
  const canEdit = me.roles.some((r) => r.role === 'ADMIN' || (r.role === 'MANAGER' && (r.propertyId === null || r.propertyId === pid)));
  // tab Tip gọi API cần quyền HR.TIP hoặc HR.SC: thiếu quyền thì ẩn tab, không để trang báo lỗi
  const canTips = hasPermAt(me, 'HR.TIP', pid) || hasPermAt(me, 'HR.SC', pid);
  const tab = searchParams.tab === 'staff' ? 'staff' : searchParams.tab === 'tips' ? 'tips' : 'sc';
  const base = `/sc?property=${pid}`;

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Phí phục vụ và tip</h1>
      <PropertyChips items={allowed} active={pid} href={(id) => `/sc?property=${id}${tab !== 'sc' ? `&tab=${tab}` : ''}`} />
      <div className="flex gap-2 border-b border-border">
        <Link href={base} className={cn('-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium', tab === 'sc' ? 'border-brand' : 'border-transparent text-muted-foreground')}>Chia quỹ phí phục vụ</Link>
        {canTips && <Link href={`${base}&tab=tips`} className={cn('-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium', tab === 'tips' ? 'border-brand' : 'border-transparent text-muted-foreground')}>Tip và trọng số bộ phận</Link>}
        <Link href={`${base}&tab=staff`} className={cn('-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium', tab === 'staff' ? 'border-brand' : 'border-transparent text-muted-foreground')}>Nhân viên</Link>
      </div>
      {tab === 'sc' ? <ScTab pid={pid} periodId={searchParams.period} canEdit={canEdit} /> : tab === 'tips' ? (canTips ? <TipsTab pid={pid} month={searchParams.month} canTip={hasPermAt(me, 'HR.TIP', pid)} canWeights={canEdit} /> : <p className="text-sm text-muted-foreground">Bạn chưa được cấp quyền xem tip và trọng số bộ phận (quyền Ghi tip hoặc Tính quỹ phí phục vụ).</p>) : <StaffTab pid={pid} canEdit={canEdit} />}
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
            <h2 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Quỹ phí phục vụ tháng {period.month.split('-').reverse().join('/')}</h2>
            <ExportButtons href={`/sc/${period.id}/export.csv`} csv csvLabel="CSV cho kế toán lương" />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ['Phí phục vụ đã chốt sổ', vnd(period.collected) + ' ₫'],
              [`Giữ lại ${period.retainBp / 100}%`, vnd(period.retained) + ' ₫'],
              ['Đem chia', vnd(period.pool) + ' ₫'],
              ['Tip điện tử', `${vnd(period.tipCollected)} ₫`],
              ['Trạng thái', period.status === 'APPROVED' ? `Đã duyệt, ${period.approvedBy}` : 'Nháp, chưa khoá'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-muted p-3">
                <div className="text-xs text-muted-foreground">{k}</div>
                <div className="text-lg font-semibold">{v}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Quỹ chỉ tính các ngày đã chạy kiểm toán đêm.{' '}
            {period.basis === 'HOURS'
              ? 'Chia theo giờ công đã chấm (ngày có mặt trên bảng công; ngày chấm tay không có giờ thì tính 8 giờ mỗi công): điểm = hệ số bậc × trọng số bộ phận × giờ công × KPI. Duyệt cần bảng công tháng đã khoá.'
              : 'Điểm = hệ số bậc × ngày công × KPI.'}{' '}
            Tiền = quỹ × điểm ÷ tổng điểm, làm tròn để tổng khớp từng đồng. Tip đích danh trả thẳng người được tip, tip chung chia cùng tỉ lệ. Bút toán khi duyệt: Nợ 3388 / Có 334.
          </p>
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
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b border-border"><th className="py-2">Mã</th><th className="max-md:min-w-[10rem]">Họ tên</th><th>Bộ phận</th><th className="max-md:min-w-[8rem]">Chức danh</th><th>Bậc (hệ số)</th><th>Vào làm</th><th>Trạng thái</th></tr>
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
      </table></div>
      {canEdit && <EmployeeForm propertyId={pid} grades={grades} />}
    </div>
  );
}

async function TipsTab({ pid, month, canTip, canWeights }: { pid: string; month?: string; canTip: boolean; canWeights: boolean }) {
  type TipRow = { id: string; businessDate: string; sourceLabel: string; methodLabel: string; amount: string; ref: string | null; employee: string | null; periodId: string | null; recordedBy: string; voidedAt: string | null; voidedBy: string | null; voidReason: string | null };
  type TipList = { month: string; businessDate: string; period: { id: string; status: string; basis: string } | null; total: string; direct: string; rows: TipRow[]; employees: { id: string; label: string }[] };
  const m = month && /^\d{4}-\d{2}$/.test(month) ? month : undefined;
  const [list, weights] = await Promise.all([
    api<TipList>(`/properties/${pid}/guest-tips${m ? `?month=${m}` : ''}`),
    api<{ department: string; weightBp: number; configured: boolean }[]>(`/properties/${pid}/sc-dept-weights`),
  ]);
  const locked = list.period?.status === 'APPROVED';
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl font-semibold">Tip điện tử tháng {list.month.split('-').reverse().join('/')}</h2>
          <FilterForm className="flex items-center gap-2 text-sm">
            <input type="hidden" name="property" value={pid} />
            <input type="hidden" name="tab" value="tips" />
            <MonthInput name="month" required defaultValue={list.month} aria-label="Tháng" />
          </FilterForm>
        </div>
        <p className="text-sm text-muted-foreground">Tip khách trả qua thẻ, VietQR, chuyển khoản vào tài khoản công ty là tiền thu hộ nhân viên: ghi Nợ 1121 / Có 3388 ngày kinh doanh, không vào doanh thu, không xuất hoá đơn. Cuối tháng chia cùng kỳ phí phục vụ (Nợ 3388 / Có 334), cộng vào thu nhập chịu thuế TNCN trên bảng lương. Tip đã ghi trên lịch hẹn spa là tip riêng của kỹ thuật viên (bảng kê spa), không ghi lại ở đây để khỏi trùng.</p>
        {canTip && !locked && list.month === list.businessDate.slice(0, 7) && <TipForm propertyId={pid} employees={list.employees} />}
        {locked && <p className="rounded-md bg-muted p-3 text-sm">Kỳ chia tháng này đã duyệt: không ghi, không huỷ tip của tháng được nữa.</p>}
        <div className="flex gap-6 text-sm"><span>Tổng: <b className="tabular-nums">{vnd(list.total)} ₫</b></span><span>Đích danh: <b className="tabular-nums">{vnd(list.direct)} ₫</b></span></div>
        {list.rows.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Chưa có tip điện tử nào trong tháng.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày</th><th>Bộ phận, hình thức</th><th className="text-right">Số tiền</th><th className="pl-4">Người được tip</th><th>Người ghi</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {list.rows.map((r) => (
                  <tr key={r.id} className={cn('border-t border-border align-top', r.voidedAt && 'text-muted-foreground line-through')}>
                    <td className="py-1.5 tabular-nums">{fmtDate(r.businessDate)}</td>
                    <td>{r.sourceLabel}<span className="block text-xs text-muted-foreground">{r.methodLabel}{r.ref ? `, ${r.ref}` : ''}</span></td>
                    <td className="text-right tabular-nums">{vnd(r.amount)}</td>
                    <td className="pl-4">{r.employee ?? <span className="text-muted-foreground">Quỹ chung</span>}</td>
                    <td className="text-xs">{r.recordedBy}{r.voidedAt && <span className="block no-underline">Huỷ {fmtDateTime(r.voidedAt)}, {r.voidedBy}: {r.voidReason}</span>}</td>
                    <td>{canTip && !r.voidedAt && !r.periodId && !locked && <VoidTip id={r.id} subject={`Tip ${vnd(r.amount)} ₫ ngày ${fmtDate(r.businessDate)}`} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <aside className="space-y-2">
        <h2 className="font-semibold">Trọng số bộ phận</h2>
        <p className="text-xs text-muted-foreground">Dùng khi kỳ chia chọn cách chia theo giờ công. 1 là bình thường; bộ phận trực tiếp phục vụ khách có thể đặt cao hơn. Đổi trọng số ghi nhật ký.</p>
        {canWeights ? <WeightsForm propertyId={pid} rows={weights} /> : (
          <ul className="text-sm">{weights.map((w) => <li key={w.department} className="flex justify-between border-t border-border py-1"><span>{w.department}</span><span className="tabular-nums">{(w.weightBp / 10000).toFixed(2).replace('.', ',')}</span></li>)}</ul>
        )}
      </aside>
    </div>
  );
}
