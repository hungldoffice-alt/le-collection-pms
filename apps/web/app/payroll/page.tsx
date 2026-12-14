import Link from 'next/link';
import type { Me, PayrollConfig, PayrollRunDetail, PayrollRunRow, Property, TimesheetView } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { vnToday } from '../hr/labels';
import { DEPT_VI, pctBp, STATUS_VI } from './labels';
import { PayslipCard } from './payslip';
import { BonusDialog, ComputeButton, PayslipDialog, RunActions, SettingsDialog } from './payroll-client';

const TABS = [
  ['run', 'Bảng lương'],
  ['history', 'Các kỳ lương'],
  ['settings', 'Tham số'],
] as const;
type Tab = (typeof TABS)[number][0];
type SP = { tab?: string; property?: string; month?: string };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const shiftMonth = (m: string, n: number) => {
  const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};
const vnd = (s: string) => Number(s).toLocaleString('vi-VN');
const add = (xs: string[]) => xs.reduce((a, x) => a + BigInt(x), 0n).toString();

/** Tính lương (theo Smile HR): lập từ bảng công đã khoá, BHXH/BHYT/BHTN, thuế TNCN, duyệt ghi sổ, chi lương, file chuyển khoản */
export default async function PayrollPage(props0: { searchParams: Promise<SP> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const roleAt = (roles: string[], pid: string) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid)));
  const allowed = props.filter((p) => roleAt(['MANAGER', 'ACCOUNTANT', 'HR'], p.id));
  const pid = allowed.some((p) => p.id === sp.property) ? sp.property! : allowed[0]?.id;
  if (!pid) return <EmptyState title="Bạn không có quyền xem bảng lương" description="Phiếu lương của bạn nằm ở mục Của tôi." action={<Link className="underline" href="/me">Mở Của tôi</Link>} />;
  const tab: Tab = (TABS.some(([k]) => k === sp.tab) ? sp.tab : 'run') as Tab;
  const today = vnToday();
  const month = sp.month && MONTH.test(sp.month) ? sp.month : shiftMonth(today.slice(0, 7), -1);
  const href = (patch: Partial<SP>) => `/payroll?${new URLSearchParams(Object.entries({ tab, property: pid, month, ...patch }).filter(([, v]) => v) as [string, string][])}`;
  const canEdit = roleAt(['MANAGER', 'ACCOUNTANT', 'HR'], pid);
  const canApprove = roleAt(['MANAGER', 'ACCOUNTANT'], pid);

  return (
    <div className="space-y-4">
      <PageHeader title="Bảng lương" description="Lập từ bảng công đã khoá và hợp đồng đang hiệu lực. Duyệt thì ghi sổ chi phí lương, bảo hiểm, thuế TNCN; chi lương ghi Nợ 334." />
      <PropertyChips items={allowed} active={pid} href={(id) => href({ property: id })} />
      <LinkTabs active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: href({ tab: k }) }))} />
      {tab === 'run' && <RunTab pid={pid} month={month} href={href} canEdit={canEdit} canApprove={canApprove} today={today} />}
      {tab === 'history' && <HistoryTab pid={pid} href={href} />}
      {tab === 'settings' && <SettingsTab props={props} canEdit={roleAt(['MANAGER', 'ACCOUNTANT'], pid)} />}
    </div>
  );
}

async function RunTab({ pid, month, href, canEdit, canApprove, today }: { pid: string; month: string; href: (p: Partial<SP>) => string; canEdit: boolean; canApprove: boolean; today: string }) {
  const [runs, ts] = await Promise.all([api<PayrollRunRow[]>(`/properties/${pid}/payroll`), api<TimesheetView>(`/properties/${pid}/timesheet?month=${month}`)]);
  const live = runs.find((r) => r.month === month && r.status !== 'CANCELLED');
  const run = live ? await api<PayrollRunDetail>(`/payroll/${live.id}`) : null;
  const nav = (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Link className="rounded-md border px-3 py-1" href={href({ month: shiftMonth(month, -1) })}>Tháng trước</Link>
      <span className="font-medium tabular-nums">Tháng {month.slice(5)}/{month.slice(0, 4)}</span>
      <Link className="rounded-md border px-3 py-1" href={href({ month: shiftMonth(month, 1) })}>Tháng sau</Link>
      {run && <Badge variant={run.status === 'PAID' ? 'default' : run.status === 'APPROVED' ? 'secondary' : 'outline'}>{STATUS_VI[run.status]}</Badge>}
      {run?.voucherNo && <span className="text-muted-foreground">Chứng từ {run.voucherNo}{run.payVoucherNo ? `, chi ${run.payVoucherNo}` : ''}</span>}
    </div>
  );
  if (!run) {
    return (
      <div className="space-y-4">
        {nav}
        {ts.locked ? (
          <EmptyState title="Chưa có bảng lương tháng này" description={`Bảng công đã khoá (${ts.rows.length} nhân viên). Lập bảng lương để xem phiếu lương, nhập thưởng rồi duyệt.`} action={canEdit ? <ComputeButton pid={pid} month={month} /> : undefined} />
        ) : (
          <EmptyState title="Bảng công tháng này chưa khoá" description="Khoá bảng công ở mục Nhân sự trước, để số ngày công không còn thay đổi khi tính lương." action={<Link className="underline" href={`/hr?tab=timesheet&property=${pid}&month=${month}`}>Mở bảng công</Link>} />
        )}
      </div>
    );
  }
  const L = run.lines;
  const ins = add(L.flatMap((l) => [l.empSi, l.empHi, l.empUi]));
  const pit = add(L.map((l) => l.pit));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {nav}
        <div className="flex flex-wrap items-start gap-2">
          {run.status === 'DRAFT' && canEdit && <ComputeButton pid={pid} month={month} again />}
          {(run.status === 'APPROVED' || run.status === 'PAID') && canApprove && <a className="inline-flex h-11 items-center rounded-md border px-4 text-sm" href={`/payroll/${run.id}/bank-file.csv`}>File chuyển khoản (CSV)</a>}
          <RunActions id={run.id} status={run.status} canApprove={canApprove} canEdit={canEdit} today={today} net={run.net} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Nhân viên" value={L.length} />
        <Stat label="Tổng thu nhập" value={<Money value={run.gross} />} />
        <Stat label="BH người lao động" value={<Money value={ins} />} />
        <Stat label="Thuế TNCN" value={<Money value={pit} />} />
        <Stat label="Thực lĩnh" value={<Money value={run.net} />} sub={<>DN đóng BH, KPCĐ <Money value={run.employerCost} /></>} />
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nhân viên</TableHead><TableHead>Bộ phận</TableHead><TableHead className="text-right">Công</TableHead><TableHead className="text-right">Lương</TableHead><TableHead className="text-right">Phụ cấp</TableHead><TableHead className="text-right">Làm thêm</TableHead><TableHead className="text-right">Thưởng</TableHead><TableHead className="text-right">SC</TableHead><TableHead className="text-right">Tổng TN</TableHead><TableHead className="text-right">BH</TableHead><TableHead className="text-right">Thuế</TableHead><TableHead className="text-right">Thực lĩnh</TableHead>{run.status === 'DRAFT' && canEdit && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {L.map((l) => (
              <TableRow key={l.id}>
                <TableCell><PayslipDialog title={`${l.employee!.code} ${l.employee!.fullName}`} label={<span><span className="font-medium">{l.employee!.fullName}</span><span className="block text-xs text-muted-foreground">{l.employee!.code}{!l.employee!.bankAccount ? ', chưa có số TK' : ''}</span></span>}><PayslipCard l={l} month={month} /></PayslipDialog></TableCell>
                <TableCell>{DEPT_VI[l.department] ?? l.department}</TableCell>
                <TableCell className="text-right tabular-nums">{vnd(String(Number(l.workDays) + Number(l.paidLeave)))}/{vnd(l.stdDays)}</TableCell>
                <TableCell className="text-right"><Money value={l.salary} /></TableCell>
                <TableCell className="text-right"><Money value={add([l.allowanceTaxable, l.allowanceExempt])} /></TableCell>
                <TableCell className="text-right"><Money value={l.otPay} /></TableCell>
                <TableCell className="text-right"><Money value={l.bonus} /></TableCell>
                <TableCell className="text-right"><Money value={l.scAmount} /></TableCell>
                <TableCell className="text-right font-medium"><Money value={l.gross} /></TableCell>
                <TableCell className="text-right"><Money value={add([l.empSi, l.empHi, l.empUi])} /></TableCell>
                <TableCell className="text-right"><Money value={l.pit} /></TableCell>
                <TableCell className="text-right font-semibold"><Money value={l.net} /></TableCell>
                {run.status === 'DRAFT' && canEdit && <TableCell><BonusDialog id={l.id} name={l.employee!.fullName} bonus={l.bonus} note={l.note} /></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">Bấm tên nhân viên để xem phiếu lương. Tính lúc {dmy(run.computedAt)} bởi {run.createdBy}{run.approvedBy ? `, duyệt bởi ${run.approvedBy}` : ''}. Phí phục vụ đã ghi Có 334 khi duyệt kỳ chia SC nên không ghi chi phí lần nữa.</p>
    </div>
  );
}

async function HistoryTab({ pid, href }: { pid: string; href: (p: Partial<SP>) => string }) {
  const runs = await api<PayrollRunRow[]>(`/properties/${pid}/payroll`);
  if (!runs.length) return <EmptyState title="Chưa có kỳ lương nào" description="Khoá bảng công tháng rồi lập bảng lương ở tab Bảng lương." />;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader><TableRow><TableHead>Tháng</TableHead><TableHead>Trạng thái</TableHead><TableHead className="text-right">Tổng thu nhập</TableHead><TableHead className="text-right">Thực lĩnh</TableHead><TableHead className="text-right">DN đóng BH, KPCĐ</TableHead><TableHead>Ghi chú</TableHead></TableRow></TableHeader>
        <TableBody>
          {runs.map((r) => (
            <TableRow key={r.id}>
              <TableCell>{r.status === 'CANCELLED' ? `${r.month.slice(5)}/${r.month.slice(0, 4)}` : <Link className="underline" href={href({ tab: 'run', month: r.month })}>{r.month.slice(5)}/{r.month.slice(0, 4)}</Link>}</TableCell>
              <TableCell><Badge variant={r.status === 'PAID' ? 'default' : r.status === 'CANCELLED' ? 'outline' : 'secondary'}>{STATUS_VI[r.status]}</Badge></TableCell>
              <TableCell className="text-right"><Money value={r.gross} /></TableCell>
              <TableCell className="text-right"><Money value={r.net} /></TableCell>
              <TableCell className="text-right"><Money value={r.employerCost} /></TableCell>
              <TableCell className="text-sm text-muted-foreground">{r.cancelReason ?? (r.paidAt ? `Chi ${dmy(r.paidAt)} (${r.payMethod === 'CASH' ? 'tiền mặt' : 'chuyển khoản'})` : '')}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

async function SettingsTab({ props, canEdit }: { props: Property[]; canEdit: boolean }) {
  const c = await api<PayrollConfig>('/payroll-settings');
  const rows: [string, React.ReactNode][] = [
    ['Giảm trừ bản thân', <Money key="p" value={c.personalDeduction} />],
    ['Giảm trừ mỗi người phụ thuộc', <Money key="d" value={c.dependentDeduction} />],
    ['Biểu thuế lũy tiến', c.pit.map((b, i) => `${b.upTo ? `đến ${vnd(b.upTo)}` : `trên ${vnd(c.pit[i - 1]?.upTo ?? '0')}`}: ${pctBp(b.rateBp)}`).join('; ')],
    ['HĐ dưới 3 tháng, thử việc', `khấu trừ ${pctBp(c.flatRateBp)} khi thu nhập từ ${vnd(c.flatThreshold)} đ`],
    ['Người lao động đóng', `BHXH ${pctBp(c.employee.si)}, BHYT ${pctBp(c.employee.hi)}, BHTN ${pctBp(c.employee.ui)}`],
    ['Doanh nghiệp đóng', `BHXH ${pctBp(c.employer.si)}, BHYT ${pctBp(c.employer.hi)}, BHTN ${pctBp(c.employer.ui)}, KPCĐ ${pctBp(c.employer.union)}`],
    ['Trần đóng bảo hiểm', `BHXH, BHYT ${c.capMultiple} × lương cơ sở ${vnd(c.baseSalaryRef)}; BHTN ${c.capMultiple} × lương tối thiểu vùng`],
    ['Lương tối thiểu vùng', Object.entries(c.regionMinWage).map(([k, v]) => `${k}: ${vnd(v)}`).join('; ')],
    ['Vùng của cơ sở', props.map((p) => `${p.name}: ${c.propertyRegion[p.id] ?? c.propertyRegion.default ?? 'II'}`).join('; ')],
    ['Làm thêm giờ', `${pctBp(c.otRateBp)} lương giờ (lương giờ = lương HĐ / ngày công chuẩn / ${c.hoursPerDay} giờ); phần trên 100% không chịu thuế`],
    ['Không đóng bảo hiểm khi', `nghỉ không lương từ ${c.minPaidDaysForInsurance} ngày trong tháng; hợp đồng thử việc`],
    ['Phí phục vụ (SC)', c.includeSc ? 'đưa vào phiếu lương, tính thuế, chi cùng lương' : 'không đưa vào phiếu lương'],
    ['TK chi phí theo bộ phận', Object.entries(c.expenseAccounts).map(([k, v]) => `${k === 'default' ? 'mặc định' : (DEPT_VI[k] ?? k)}: ${v}`).join('; ')],
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Mặc định theo quy định 2026 (giảm trừ gia cảnh NQ 110/2025, lương tối thiểu vùng NĐ 293/2025). Kế toán nên soát lại vùng lương của từng cơ sở.</p>
        {canEdit && <SettingsDialog cfg={c} props={props} />}
      </div>
      <dl className="divide-y rounded-lg border text-sm">
        {rows.map(([k, v]) => <div key={k} className="grid gap-1 px-3 py-2 sm:grid-cols-[16rem_1fr]"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </div>
  );
}
