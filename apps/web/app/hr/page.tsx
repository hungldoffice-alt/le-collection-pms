import Link from 'next/link';
import type { AttendanceCode, AttendanceGrid, ClockPolicy, PendingOt, DailyAttendance, Employee, OrgStructure, LeaveRequestRow, LeaveType, Me, Property, RosterView, ScGrade, TimesheetView, TrainingView, WorkShift } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EmployeeForm, EmployeeOrgEdit, EmployeeStatus } from '../sc/sc-client';
import { OrgChart } from './org-chart';
import { deptName, levelLabel } from '@lc/shared';
import { addDaysIso, ATT_VI, LEAVE_STATUS_VI, mondayOf, TRAINING_KIND_VI, TRAINING_RESULT_VI, vnToday, WEEKDAY } from './labels';
import { AttendanceDialog, CompDialog, LeaveActions, LeaveDialog, LockButton, RosterGrid, ShiftDialog, TrainingDialog } from './hr-client';
import { money } from '@/lib/format';
import { ClockPolicyForm, OtRow } from './overtime-client';
import { SopTab } from './sop';
import { AttendanceCodeDialog, AttendanceImportDialog, KIND_VI } from './attendance-codes-client';

const TABS = [
  ['roster', 'Lịch ca'],
  ['attendance', 'Chấm công'],
  ['leave', 'Nghỉ phép'],
  ['grid', 'Bảng chấm công'],
  ['timesheet', 'Bảng công'],
  ['overtime', 'Tăng ca'],
  ['sop', 'Chứng chỉ SOP'],
  ['training', 'Đào tạo'],
  ['org', 'Cơ cấu tổ chức'],
  ['staff', 'Nhân viên'],
  ['shifts', 'Ca làm việc'],
] as const;
type Tab = (typeof TABS)[number][0];
type SP = { tab?: string; property?: string; week?: string; date?: string; month?: string; status?: string };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const HQ = 'HQ';
/** 15/12/2026: kỳ công của công ty từ ngày 27 tháng trước đến ngày 26 tháng này; trả ngày bắt đầu kỳ chứa ngày d */
const cycleStart = (d: string) => {
  if (Number(d.slice(8, 10)) >= 27) return `${d.slice(0, 7)}-27`;
  return `${shiftMonth(d.slice(0, 7), -1)}-27`;
};
const cycleEnd = (from: string) => `${shiftMonth(from.slice(0, 7), 1)}-26`;
const shiftMonth = (m: string, n: number) => {
  const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

/** Nhân sự (theo Smile HR): xếp ca, chấm công, nghỉ phép, bảng công tháng, hồ sơ và hợp đồng */
export default async function HrPage(props0: { searchParams: Promise<SP> }) {
  const sp = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const roleAt = (roles: string[], pid: string) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid)));
  const allowed = props.filter((p) => roleAt(['MANAGER', 'ACCOUNTANT', 'HR', 'VIEWER'], p.id));
  // 14/12: nhân sự văn phòng điều hành chỉ người có quyền hồ sơ nhân viên toàn chuỗi thêm, sửa (máy chủ kiểm lại)
  const canHq = me.roles.some((r) => r.role === 'ADMIN' && r.propertyId === null) || !!me.perms?.some((p) => p.propertyId === null && p.codes.includes('HR.EMPLOYEE'));
  // 15/12/2026: mục "Văn phòng điều hành" (khối HQ) cạnh các cơ sở, cho nhân sự toàn chuỗi
  if (canHq && sp.property === HQ) return <HqSection sp={sp} chips={[...allowed, { id: HQ, name: 'Văn phòng điều hành' }]} />;
  const pid = allowed.some((p) => p.id === sp.property) ? sp.property! : allowed[0]?.id;
  if (!pid) return <EmptyState title="Bạn không có quyền nhân sự" description="Xem lịch ca và xin nghỉ của bạn ở mục Của tôi." action={<Link className="underline" href="/me">Mở Của tôi</Link>} />;
  const canEdit = roleAt(['MANAGER', 'HR'], pid);
  const isManager = roleAt(['MANAGER'], pid);
  const tab: Tab = (TABS.some(([k]) => k === sp.tab) ? sp.tab : 'roster') as Tab;
  const today = vnToday();
  const href = (patch: Partial<SP>) => `/hr?${new URLSearchParams(Object.entries({ tab, property: pid, ...patch }).filter(([, v]) => v) as [string, string][])}`;
  const chips = canHq ? [...allowed, { id: HQ, name: 'Văn phòng điều hành' }] : allowed;

  return (
    <div className="space-y-4">
      <PageHeader title="Nhân sự" description="Xếp ca theo tuần, chấm công theo ngày, duyệt nghỉ phép, khoá bảng công cuối tháng để tính lương." />
      <PropertyChips items={chips} active={pid} href={(id) => (id === HQ ? `/hr?tab=staff&property=${HQ}` : `/hr?tab=${tab}&property=${id}`)} />
      <LinkTabs active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: `/hr?tab=${k}&property=${pid}` }))} />
      {tab === 'grid' && <GridTab scope={pid} from={cycleStart(sp.date && DATE.test(sp.date) ? sp.date : today)} href={href} canImport={canEdit} />}
      {tab === 'roster' && <RosterTab pid={pid} week={sp.week && DATE.test(sp.week) ? mondayOf(sp.week) : mondayOf(today)} href={href} canEdit={canEdit} />}
      {tab === 'attendance' && <AttendanceTab pid={pid} date={sp.date && DATE.test(sp.date) ? sp.date : today} href={href} canEdit={canEdit} />}
      {tab === 'leave' && <LeaveTab pid={pid} status={sp.status} href={href} canEdit={canEdit} me={me} />}
      {tab === 'timesheet' && <TimesheetTab pid={pid} month={sp.month && MONTH.test(sp.month) ? sp.month : today.slice(0, 7)} href={href} canEdit={canEdit} isManager={isManager} />}
      {tab === 'overtime' && <OvertimeTab pid={pid} isManager={isManager} props={props} />}
      {tab === 'sop' && <SopTab pid={pid} isManager={isManager} />}
      {tab === 'training' && <TrainingTab pid={pid} year={sp.month && /^\d{4}$/.test(sp.month) ? Number(sp.month) : Number(today.slice(0, 4))} href={href} canEdit={canEdit} />}
      {tab === 'org' && <OrgTab />}
      {tab === 'staff' && <StaffTab pid={pid} canEdit={canEdit} canHq={canHq} />}
      {tab === 'shifts' && <ShiftsTab pid={pid} canEdit={canEdit} canHq={canHq} />}
    </div>
  );
}

const HQ_TABS = [
  ['staff', 'Nhân viên'],
  ['grid', 'Bảng chấm công'],
  ['org', 'Cơ cấu tổ chức'],
] as const;

/**
 * 15/12/2026: khối văn phòng điều hành (HQ): nhân sự các phòng ban của công ty, không thuộc riêng cơ sở nào.
 * Hồ sơ vẫn gắn một cơ sở gốc (để tính lương, chấm công); chỉ người có quyền hồ sơ nhân viên toàn chuỗi xem và sửa.
 */
async function HqSection({ sp, chips }: { sp: SP; chips: { id: string; name: string }[] }) {
  const tab = (HQ_TABS.some(([k]) => k === sp.tab) ? sp.tab : 'staff') as (typeof HQ_TABS)[number][0];
  const href = (patch: Partial<SP>) => `/hr?${new URLSearchParams(Object.entries({ tab, property: HQ, ...patch }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <div className="space-y-4">
      <PageHeader title="Nhân sự · Văn phòng điều hành" description="Ban điều hành và các phòng ban của công ty: hồ sơ, cấp bậc, bảng chấm công theo kỳ 27 → 26." />
      <PropertyChips items={chips} active={HQ} href={(id) => (id === HQ ? `/hr?tab=${tab}&property=${HQ}` : `/hr?tab=${tab === 'grid' ? 'grid' : 'staff'}&property=${id}`)} />
      <LinkTabs active={tab} items={HQ_TABS.map(([k, label]) => ({ key: k, label, href: `/hr?tab=${k}&property=${HQ}` }))} />
      {tab === 'staff' && <HqStaffTab />}
      {tab === 'grid' && <GridTab scope={HQ} from={cycleStart(sp.date && DATE.test(sp.date) ? sp.date : vnToday())} href={href} canImport />}
      {tab === 'org' && <OrgTab />}
    </div>
  );
}

async function HqStaffTab() {
  const [emps, grades, props] = await Promise.all([api<Employee[]>('/hq/employees'), api<ScGrade[]>('/sc-grades'), api<Property[]>('/properties')]);
  const base = props.find((p) => p.id === 'LE_BOUTIQUE')?.id ?? props[0]?.id;
  const name = (id: string) => props.find((p) => p.id === id)?.name ?? id;
  const active = emps.filter((e) => e.status !== 'TERMINATED');
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Nhân sự đang làm" value={active.length} />
        <Stat label="Phòng ban" value={new Set(active.map((e) => e.department)).size} />
      </div>
      {base && <EmployeeForm propertyId={base} grades={grades} canHq hq />}
      {emps.length === 0 ? <EmptyState title="Chưa có nhân sự văn phòng điều hành" description="Thêm nhân viên, chọn khối Văn phòng điều hành và phòng ban." /> : (
        <Table>
          <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Họ tên</TableHead><TableHead>Cấp</TableHead><TableHead>Phòng ban</TableHead><TableHead>Chức danh</TableHead><TableHead>Cơ sở gốc</TableHead><TableHead>Vào làm</TableHead><TableHead>Trạng thái</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {emps.map((e) => (
              <TableRow key={e.id} className={cn(e.status === 'TERMINATED' && 'text-muted-foreground')}>
                <TableCell>{e.code}</TableCell>
                <TableCell className="font-medium"><Link className="underline-offset-2 hover:underline" href={`/hr/employees/${e.id}`}>{e.fullName}</Link></TableCell>
                <TableCell className="whitespace-nowrap">{levelLabel(e.orgUnit, e.orgLevel)}</TableCell>
                <TableCell>{deptName(e.department)}</TableCell>
                <TableCell>{e.position}<EmployeeOrgEdit id={e.id} unit={e.orgUnit} level={e.orgLevel} department={e.department} position={e.position} canHq /></TableCell>
                <TableCell>{e.propertyId ? name(e.propertyId) : ""}</TableCell>
                <TableCell>{dmy(e.startDate)}</TableCell>
                <TableCell><EmployeeStatus id={e.id} status={e.status} /></TableCell>
                <TableCell className="text-right"><Link className="text-sm underline-offset-2 hover:underline" href={`/hr/employees/${e.id}`}>Hồ sơ, hợp đồng</Link></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/** 15/12/2026: bảng chấm công theo ký hiệu (W, W/2, OFF, NOP, AL…) như file Excel của công ty, kỳ 27 → 26 */
async function GridTab({ scope, from, href, canImport }: { scope: string; from: string; href: (p: Partial<SP>) => string; canImport: boolean }) {
  const to = cycleEnd(from);
  const g = await api<AttendanceGrid>(scope === HQ ? `/hq/attendance-grid?from=${from}&to=${to}` : `/properties/${scope}/attendance-grid?from=${from}&to=${to}`);
  const used = [...new Set(g.rows.flatMap((r) => Object.keys(r.counts)))];
  const order = (s: string) => { const i = g.codes.findIndex((c) => c.code === s); return i < 0 ? 999 : i; };
  used.sort((a, b) => order(a) - order(b));
  const tone = (s: string) => {
    const c = g.codes.find((x) => x.code === s);
    if (!c) return 'text-destructive';
    if (c.kind === 'OFF') return 'text-muted-foreground';
    if (c.kind === 'LEAVE' || c.kind === 'HOLIDAY') return 'bg-secondary';
    return c.payRatePct > 100 ? 'bg-warning/15 font-semibold' : '';
  };
  const prev = `${shiftMonth(from.slice(0, 7), -1)}-27`;
  const next = `${shiftMonth(from.slice(0, 7), 1)}-27`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Nav prev={href({ date: prev })} next={href({ date: next })} label={`Kỳ công ${dmy(from)} – ${dmy(to)}`} />
        {canImport && <AttendanceImportDialog />}
      </div>
      {g.locked.length > 0 && <p className="text-sm text-muted-foreground">Bảng công đã khoá: {g.locked.map((l) => `${l.propertyId} tháng ${l.month.slice(5)}/${l.month.slice(0, 4)}`).join(', ')}. Ô trong tháng đã khoá không sửa, không nhập được.</p>}
      {g.rows.length === 0 ? <EmptyState title="Chưa có nhân viên trong kỳ" description="Thêm hồ sơ nhân viên ở thẻ Nhân viên." /> : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full border-collapse text-center text-xs tabular-nums">
            <thead className="bg-muted/50">
              <tr>
                <th className="sticky left-0 z-10 min-w-[12rem] bg-muted p-2 text-left">Nhân viên</th>
                {g.days.map((d) => { const wd = new Date(`${d}T00:00:00Z`).getUTCDay(); return <th key={d} className={cn('min-w-[2.6rem] border-l p-1 font-normal', wd === 0 && 'text-destructive')}><div className="font-medium">{d.slice(8, 10)}</div><div className="text-[10px] text-muted-foreground">{WEEKDAY[wd]}</div></th>; })}
                <th className="border-l p-2">Công</th>
                {used.map((s) => <th key={s} className="border-l p-2">{s}</th>)}
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.employee.id} className="border-t">
                  <td className="sticky left-0 z-10 bg-card p-2 text-left"><div className="font-medium">{r.employee.fullName}</div><div className="text-[11px] text-muted-foreground">{r.employee.code} · {deptName(r.employee.department)}</div></td>
                  {g.days.map((d) => <td key={d} className={cn('border-l p-1', r.cells[d] && tone(r.cells[d]))}>{r.cells[d] ?? ''}</td>)}
                  <td className="border-l p-2 font-semibold">{r.workDays.toLocaleString('vi-VN')}</td>
                  {used.map((s) => <td key={s} className="border-l p-2">{r.counts[s] || ''}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {g.codes.filter((c) => c.isActive).map((c) => <span key={c.code}><b className="text-foreground">{c.code}</b> {c.name}</span>)}
      </div>
    </div>
  );
}

function Nav({ prev, next, label }: { prev: string; next: string; label: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <Link className="rounded-md border px-3 py-1" href={prev}>Trước</Link>
      <span className="font-medium tabular-nums">{label}</span>
      <Link className="rounded-md border px-3 py-1" href={next}>Sau</Link>
    </div>
  );
}

async function RosterTab({ pid, week, href, canEdit }: { pid: string; week: string; href: (p: Partial<SP>) => string; canEdit: boolean }) {
  const view = await api<RosterView>(`/properties/${pid}/roster?from=${week}&to=${addDaysIso(week, 6)}`);
  return (
    <div className="space-y-3">
      <Nav prev={href({ week: addDaysIso(week, -7) })} next={href({ week: addDaysIso(week, 7) })} label={`Tuần ${dmy(week)} – ${dmy(addDaysIso(week, 6))}`} />
      {view.employees.length === 0 ? <EmptyState title="Chưa có nhân viên" description="Thêm nhân viên ở tab Nhân viên trước khi xếp ca." /> : <RosterGrid key={week} pid={pid} view={view} canEdit={canEdit} />}
    </div>
  );
}

async function AttendanceTab({ pid, date, href, canEdit }: { pid: string; date: string; href: (p: Partial<SP>) => string; canEdit: boolean }) {
  const [d, codes] = await Promise.all([api<DailyAttendance>(`/properties/${pid}/attendance?date=${date}`), api<AttendanceCode[]>('/attendance-codes').catch(() => [] as AttendanceCode[])]);
  const scheduled = d.rows.filter((r) => r.roster?.kind === 'SHIFT');
  const came = d.rows.filter((r) => r.attendance?.checkIn);
  const late = d.rows.filter((r) => (r.attendance?.lateMinutes ?? 0) > 0);
  const missing = scheduled.filter((r) => !r.attendance && !r.leave);
  return (
    <div className="space-y-4">
      <Nav prev={href({ date: addDaysIso(date, -1) })} next={href({ date: addDaysIso(date, 1) })} label={`${WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${dmy(date)}${d.locked ? ' · đã khoá' : ''}`} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Có ca" value={scheduled.length} />
        <Stat label="Đã vào ca" value={came.length} />
        <Stat label="Đi muộn" value={late.length} />
        <Stat label="Chưa chấm" value={missing.length} sub="có ca, chưa có giờ vào" />
      </div>
      <Table>
        <TableHeader><TableRow><TableHead>Nhân viên</TableHead><TableHead>Ca</TableHead><TableHead>Vào</TableHead><TableHead>Ra</TableHead><TableHead className="text-right">Muộn / sớm</TableHead><TableHead className="text-right">Công</TableHead><TableHead>Trạng thái</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {d.rows.map((r) => {
            const a = r.attendance;
            return (
              <TableRow key={r.employee.id}>
                <TableCell><div className="font-medium">{r.employee.fullName}</div><div className="text-xs text-muted-foreground">{r.employee.code} · {r.employee.department}</div></TableCell>
                <TableCell>{r.roster?.kind === 'OFF' ? 'Nghỉ tuần' : r.roster?.shift ? `${r.roster.shift.code} ${r.roster.shift.startTime}–${r.roster.shift.endTime}` : '–'}</TableCell>
                <TableCell className="tabular-nums">{a?.checkIn ?? ''}</TableCell>
                <TableCell className="tabular-nums">{a?.checkOut ?? (a?.checkIn ? <span className="text-destructive">chưa ra</span> : '')}</TableCell>
                <TableCell className="text-right tabular-nums">{a && (a.lateMinutes || a.earlyMinutes) ? `${a.lateMinutes}′ / ${a.earlyMinutes}′` : ''}</TableCell>
                <TableCell className="text-right tabular-nums">{a ? Number(a.workDays) : ''}{a?.otMinutes ? <div className="text-xs text-muted-foreground">TC {a.otMinutes}′</div> : null}</TableCell>
                <TableCell>{r.leave ? <Badge variant="secondary">Phép {r.leave.typeCode}{r.leave.halfDay ? ' ½' : ''}</Badge> : a ? <Badge variant={a.status === 'ABSENT' ? 'destructive' : a.status === 'PRESENT' ? 'default' : 'secondary'}>{a.code ? `${a.code} · ` : ''}{ATT_VI[a.status]}</Badge> : null}</TableCell>
                <TableCell className="text-right">{canEdit && <AttendanceDialog pid={pid} date={date} employee={r.employee} current={a} locked={d.locked} codes={codes} />}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">Nhân viên tự chấm vào/ra ở mục Của tôi bằng tài khoản được gắn với hồ sơ. Công tính theo ca: đủ ca (thiếu không quá 60 phút) là trọn công, từ nửa ca trở lên là nửa công.</p>
    </div>
  );
}

async function LeaveTab({ pid, status, href, canEdit, me }: { pid: string; status?: string; href: (p: Partial<SP>) => string; canEdit: boolean; me: Me }) {
  const st = status ?? 'SUBMITTED';
  const [rows, types, emps] = await Promise.all([
    api<LeaveRequestRow[]>(`/properties/${pid}/leave-requests${st === 'ALL' ? '' : `?status=${st}`}`),
    api<LeaveType[]>('/leave-types'),
    api<Employee[]>(`/properties/${pid}/employees`).catch(() => [] as Employee[]),
  ]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 text-sm">
          {[['SUBMITTED', 'Chờ duyệt'], ['APPROVED', 'Đã duyệt'], ['ALL', 'Tất cả']].map(([k, l]) => <Link key={k} href={href({ status: k })} className={cn('rounded-full border px-3 py-1', st === k && 'border-primary bg-primary text-primary-foreground')}>{l}</Link>)}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <CompDialog employees={emps.filter((e) => e.status !== 'TERMINATED')} />
            <LeaveDialog employees={emps.filter((e) => e.status !== 'TERMINATED')} types={types} />
          </div>
        )}
      </div>
      {rows.length === 0 ? <EmptyState title={st === 'SUBMITTED' ? 'Không có đơn chờ duyệt' : 'Chưa có đơn nghỉ'} /> : (
        <Table>
          <TableHeader><TableRow><TableHead>Nhân viên</TableHead><TableHead>Loại</TableHead><TableHead>Thời gian</TableHead><TableHead className="text-right">Ngày</TableHead><TableHead>Lý do</TableHead><TableHead>Trạng thái</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell><div className="font-medium">{r.employee.fullName}</div><div className="text-xs text-muted-foreground">{r.employee.code} · {r.employee.department}</div></TableCell>
                <TableCell>{r.type.name}</TableCell>
                <TableCell className="whitespace-nowrap">{dmy(r.fromDate)}{r.toDate !== r.fromDate ? ` – ${dmy(r.toDate)}` : ''}{r.halfDay ? ' (nửa ngày)' : ''}</TableCell>
                <TableCell className="text-right tabular-nums">{Number(r.days)}</TableCell>
                <TableCell className="max-w-[16rem]">{r.reason}{r.decisionNote && <div className="text-xs text-muted-foreground">{r.decidedBy}: {r.decisionNote}</div>}</TableCell>
                <TableCell><Badge variant={r.status === 'APPROVED' ? 'default' : r.status === 'SUBMITTED' ? 'secondary' : 'outline'}>{LEAVE_STATUS_VI[r.status]}</Badge></TableCell>
                <TableCell><LeaveActions id={r.id} status={r.status} canDecide={canEdit} canCancel={canEdit || r.requestedBy === me.username} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

async function TimesheetTab({ pid, month, href, canEdit, isManager }: { pid: string; month: string; href: (p: Partial<SP>) => string; canEdit: boolean; isManager: boolean }) {
  const ts = await api<TimesheetView>(`/properties/${pid}/timesheet?month=${month}`);
  const sum = (k: 'workDays' | 'otHours' | 'paidLeave' | 'unpaidLeave' | 'absentDays') => ts.rows.reduce((s, r) => s + r[k], 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Nav prev={href({ month: shiftMonth(month, -1) })} next={href({ month: shiftMonth(month, 1) })} label={`Tháng ${month.slice(5)}/${month.slice(0, 4)}`} />
        {canEdit && <LockButton pid={pid} month={month} locked={ts.locked} canUnlock={isManager} />}
      </div>
      {ts.locked && <p className="text-sm text-muted-foreground">Đã khoá bởi {ts.lockedBy}. Chấm công và nghỉ phép trong tháng không sửa được nữa.</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Tổng công" value={sum('workDays').toLocaleString('vi-VN')} />
        <Stat label="Tăng ca (giờ)" value={sum('otHours').toLocaleString('vi-VN')} />
        <Stat label="Nghỉ có lương" value={sum('paidLeave').toLocaleString('vi-VN')} sub={`không lương ${sum('unpaidLeave').toLocaleString('vi-VN')}`} />
        <Stat label="Vắng không phép" value={sum('absentDays')} />
      </div>
      <Table>
        <TableHeader><TableRow><TableHead>Nhân viên</TableHead><TableHead className="text-right">Công</TableHead><TableHead className="text-right">Ngày đi làm</TableHead><TableHead className="text-right">Tăng ca (giờ)</TableHead><TableHead className="text-right">Đi muộn</TableHead><TableHead className="text-right">Phép có lương</TableHead><TableHead className="text-right">Không lương</TableHead><TableHead className="text-right">Vắng</TableHead><TableHead>Cần xử lý</TableHead></TableRow></TableHeader>
        <TableBody>
          {ts.rows.map((r) => (
            <TableRow key={r.employee.id}>
              <TableCell><div className="font-medium">{r.employee.fullName}</div><div className="text-xs text-muted-foreground">{r.employee.code} · {r.employee.position}</div></TableCell>
              <TableCell className="text-right font-medium tabular-nums">{r.workDays.toLocaleString('vi-VN')}</TableCell>
              <TableCell className="text-right tabular-nums">{r.presentDays}</TableCell>
              <TableCell className="text-right tabular-nums">{r.otHours.toLocaleString('vi-VN')}</TableCell>
              <TableCell className="text-right tabular-nums">{r.lateCount ? `${r.lateCount} lần (${r.lateMinutes}′)` : ''}</TableCell>
              <TableCell className="text-right tabular-nums">{r.paidLeave || ''}</TableCell>
              <TableCell className="text-right tabular-nums">{r.unpaidLeave || ''}</TableCell>
              <TableCell className="text-right tabular-nums">{r.absentDays || ''}</TableCell>
              <TableCell>{r.missingCheckout > 0 && <span className="text-sm text-destructive">{r.missingCheckout} ngày chưa chấm ra</span>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** 14/12: sơ đồ tổ chức: văn phòng điều hành theo phòng ban, mỗi cơ sở 3 cấp */
async function OrgTab() {
  const org = await api<OrgStructure>('/org-structure');
  return <OrgChart org={org} />;
}

async function StaffTab({ pid, canEdit, canHq }: { pid: string; canEdit: boolean; canHq: boolean }) {
  const [emps, grades] = await Promise.all([api<Employee[]>(`/properties/${pid}/employees`), api<ScGrade[]>('/sc-grades')]);
  return (
    <div className="space-y-4">
      {canEdit && <EmployeeForm propertyId={pid} grades={grades} canHq={canHq} />}
      <Table>
        <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Họ tên</TableHead><TableHead>Cấp</TableHead><TableHead>Bộ phận</TableHead><TableHead>Chức danh</TableHead><TableHead>Vào làm</TableHead><TableHead>Trạng thái</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {emps.map((e) => (
            <TableRow key={e.id}>
              <TableCell>{e.code}</TableCell>
              <TableCell className="font-medium"><Link className="underline-offset-2 hover:underline" href={`/hr/employees/${e.id}`}>{e.fullName}</Link>{e.orgUnit === 'HQ' && <div><Badge variant="secondary">Văn phòng điều hành</Badge></div>}</TableCell>
              <TableCell className="whitespace-nowrap">{levelLabel(e.orgUnit, e.orgLevel)}</TableCell>
              <TableCell>{deptName(e.department)}</TableCell>
              <TableCell>{e.position}{canEdit && (e.orgUnit !== 'HQ' || canHq) && <EmployeeOrgEdit id={e.id} unit={e.orgUnit} level={e.orgLevel} department={e.department} position={e.position} canHq={canHq} />}</TableCell>
              <TableCell>{dmy(e.startDate)}</TableCell>
              <TableCell>{canEdit ? <EmployeeStatus id={e.id} status={e.status} /> : e.status}</TableCell>
              <TableCell className="text-right"><Link className="text-sm underline-offset-2 hover:underline" href={`/hr/employees/${e.id}`}>Hồ sơ, hợp đồng</Link></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

async function ShiftsTab({ pid, canEdit, canHq }: { pid: string; canEdit: boolean; canHq: boolean }) {
  const [shifts, codes] = await Promise.all([api<WorkShift[]>(`/properties/${pid}/work-shifts`), api<AttendanceCode[]>('/attendance-codes?all=1').catch(() => [] as AttendanceCode[])]);
  return (
    <div className="space-y-6">
    <div className="space-y-3">
      <h2 className="font-semibold">Ca làm việc</h2>
      <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">Ca mẫu: sáng, chiều, đêm, hành chính. Sửa giờ theo thực tế từng cơ sở.</p>{canEdit && <ShiftDialog pid={pid} />}</div>
      <Table>
        <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Tên</TableHead><TableHead>Giờ</TableHead><TableHead className="text-right">Nghỉ giữa ca</TableHead><TableHead className="text-right">Số công</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {shifts.map((s) => (
            <TableRow key={s.id} className={cn(!s.isActive && 'text-muted-foreground')}>
              <TableCell className="font-medium">{s.code}</TableCell>
              <TableCell>{s.name}{!s.isActive && ' (ngừng dùng)'}</TableCell>
              <TableCell className="tabular-nums">{s.startTime}–{s.endTime}{s.endTime <= s.startTime ? ' (qua đêm)' : ''}</TableCell>
              <TableCell className="text-right tabular-nums">{s.breakMinutes}′</TableCell>
              <TableCell className="text-right tabular-nums">{Number(s.workDays)}</TableCell>
              <TableCell className="text-right">{canEdit && <ShiftDialog pid={pid} shift={s} />}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    {/* 15/12/2026: ký hiệu chấm công theo file chấm công của công ty, dùng chung cả chuỗi */}
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="font-semibold">Ký hiệu chấm công</h2><p className="text-sm text-muted-foreground">Dùng trên bảng chấm công và khi nhập file Excel. Hệ số lương theo Bộ luật Lao động 2019: làm ngày nghỉ tuần 200%, ngày lễ Tết 300% (chưa kể lương ngày lễ), làm đêm thêm 30%.</p></div>
        {canHq && <AttendanceCodeDialog />}
      </div>
      <Table>
        <TableHeader><TableRow><TableHead>Ký hiệu</TableHead><TableHead>Diễn giải</TableHead><TableHead>Loại</TableHead><TableHead className="text-right">Số công</TableHead><TableHead className="text-right">Hệ số lương</TableHead><TableHead>Công ty trả lương</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {codes.map((c) => (
            <TableRow key={c.code} className={cn(!c.isActive && 'text-muted-foreground')}>
              <TableCell className="font-semibold">{c.code}</TableCell>
              <TableCell>{c.name}{c.nameEn && <div className="text-xs text-muted-foreground">{c.nameEn}</div>}{!c.isActive && ' (ngừng dùng)'}</TableCell>
              <TableCell>{KIND_VI[c.kind]}{c.night ? ' · đêm' : ''}</TableCell>
              <TableCell className="text-right tabular-nums">{Number(c.workDays) || ''}</TableCell>
              <TableCell className="text-right tabular-nums">{c.payRatePct ? `${c.payRatePct}%` : ''}</TableCell>
              <TableCell>{c.kind === 'WORK' ? '' : c.paid ? 'Có' : 'Không (BHXH chi trả hoặc nghỉ không lương)'}</TableCell>
              <TableCell className="text-right">{canHq && <AttendanceCodeDialog code={c} />}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    </div>
  );
}

async function TrainingTab({ pid, year, href, canEdit }: { pid: string; year: number; href: (p: Partial<SP>) => string; canEdit: boolean }) {
  const [v, emps] = await Promise.all([api<TrainingView>(`/properties/${pid}/training?year=${year}`), api<Employee[]>(`/properties/${pid}/employees`).catch(() => [] as Employee[])]);
  const active = emps.filter((e) => e.status !== 'TERMINATED');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Nav prev={href({ month: String(year - 1) })} next={href({ month: String(year + 1) })} label={`Năm ${year}`} />
        {canEdit && active.length > 0 && <TrainingDialog employees={active} />}
      </div>
      {v.expiring.length > 0 && (
        <div className="rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm">
          <div className="mb-1 font-medium">Chứng chỉ cần học lại</div>
          <ul className="space-y-0.5">
            {v.expiring.map((r) => <li key={r.id}>{r.employee?.fullName} ({r.employee?.code}): {r.title} {r.expired ? 'đã hết hạn' : 'hết hạn'} ngày {dmy(r.expiresOn!)}</li>)}
          </ul>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Lượt đào tạo" value={v.summary.courses} />
        <Stat label="Người được đào tạo" value={v.summary.people} />
        <Stat label="Tổng giờ" value={v.summary.hours.toLocaleString('vi-VN')} />
        <Stat label="Chi phí" value={`${money(v.summary.cost)} ₫`} />
      </div>
      {v.records.length === 0 ? <EmptyState title={`Chưa có hồ sơ đào tạo năm ${year}`} description="Thêm khoá đào tạo nội bộ, khoá bên ngoài hoặc chứng chỉ bắt buộc của nhân viên." /> : (
        <Table>
          <TableHeader><TableRow><TableHead>Nhân viên</TableHead><TableHead>Khoá / chứng chỉ</TableHead><TableHead>Thời gian</TableHead><TableHead className="text-right">Giờ</TableHead><TableHead className="text-right">Chi phí</TableHead><TableHead>Kết quả</TableHead><TableHead>Hạn</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {v.records.map((r) => (
              <TableRow key={r.id}>
                <TableCell><div className="font-medium">{r.employee?.fullName}</div><div className="text-xs text-muted-foreground">{r.employee?.code} · {r.employee?.department}</div></TableCell>
                <TableCell><div>{r.title}</div><div className="text-xs text-muted-foreground">{TRAINING_KIND_VI[r.kind]}{r.provider ? ` · ${r.provider}` : ''}{r.certificateNo ? ` · số ${r.certificateNo}` : ''}</div></TableCell>
                <TableCell className="whitespace-nowrap">{dmy(r.startDate)}{r.endDate && r.endDate !== r.startDate ? ` – ${dmy(r.endDate)}` : ''}</TableCell>
                <TableCell className="text-right tabular-nums">{Number(r.hours) || ''}</TableCell>
                <TableCell className="text-right tabular-nums">{r.cost !== '0' ? money(r.cost) : ''}</TableCell>
                <TableCell>{r.result ? TRAINING_RESULT_VI[r.result] : ''}</TableCell>
                <TableCell className="whitespace-nowrap">{r.expiresOn ? dmy(r.expiresOn) : ''}</TableCell>
                <TableCell>{canEdit && <TrainingDialog employees={active} record={r} />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/** Phase 29: tăng ca / làm đêm theo chấm công chờ quản lý duyệt; chỉ phần được duyệt vào bảng lương */
async function OvertimeTab({ pid, isManager, props }: { pid: string; isManager: boolean; props: Property[] }) {
  const [rows, policy] = await Promise.all([api<PendingOt[]>(`/properties/${pid}/overtime-pending`), api<ClockPolicy>(`/properties/${pid}/clock-policy`)]);
  const names = Object.fromEntries(props.map((p) => [p.id, p.name]));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Khi nhân viên chấm ra muộn hơn giờ hết ca từ 15 phút, hoặc làm trong khung 22:00–06:00, hệ thống ghi thành đề nghị. Bảng công không khoá được khi còn đề nghị chưa duyệt. Không tự duyệt cho chính mình.</p>
      {rows.length === 0 ? (
        <EmptyState title="Không có tăng ca chờ duyệt" description="Đề nghị mới hiện ở đây sau khi nhân viên chấm ra ca." />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">{rows.map((r) => <OtRow key={r.id} r={r} names={names} canDecide={isManager} />)}</ul>
      )}
      <ClockPolicyForm pid={pid} p={policy} canEdit={isManager} />
    </div>
  );
}
