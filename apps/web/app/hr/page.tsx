import Link from 'next/link';
import type { ClockPolicy, PendingOt, DailyAttendance, Employee, OrgStructure, LeaveRequestRow, LeaveType, Me, Property, RosterView, ScGrade, TimesheetView, TrainingView, WorkShift } from '@/lib/api';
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
import { ATTENDANCE_CODES, attendanceCode, deptName, HQ_DEPARTMENTS, levelLabel } from '@lc/shared';
import { ImportAttendanceDialog } from './attendance-import-client';
import { addDaysIso, ATT_VI, LEAVE_STATUS_VI, mondayOf, TRAINING_KIND_VI, TRAINING_RESULT_VI, vnToday, WEEKDAY } from './labels';
import { AttendanceDialog, CompDialog, LeaveActions, LeaveDialog, LockButton, RosterGrid, ShiftDialog, TrainingDialog } from './hr-client';
import { money } from '@/lib/format';
import { ClockPolicyForm, OtRow } from './overtime-client';
import { SopTab } from './sop';
import { ui } from '@/lib/ui';

const TABS = [
  ['roster', 'Lịch ca'],
  ['attendance', 'Chấm công'],
  ['leave', 'Nghỉ phép'],
  ['timesheet', 'Bảng công'],
  ['overtime', 'Tăng ca'],
  ['sop', 'Chứng chỉ SOP'],
  ['training', 'Đào tạo'],
  ['org', 'Cơ cấu tổ chức'],
  ['hq', 'Khối văn phòng điều hành'],
  ['staff', 'Nhân viên'],
  ['shifts', 'Ca làm việc'],
] as const;
type Tab = (typeof TABS)[number][0];
type SP = { tab?: string; property?: string; week?: string; date?: string; month?: string; status?: string };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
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
  const pid = allowed.some((p) => p.id === sp.property) ? sp.property! : allowed[0]?.id;
  if (!pid) return <EmptyState title="Bạn không có quyền nhân sự" description="Xem lịch ca và xin nghỉ của bạn ở mục Của tôi." action={<Link className={ui.ghost} href="/me">Mở Của tôi</Link>} />;
  const canEdit = roleAt(['MANAGER', 'HR'], pid);
  const isManager = roleAt(['MANAGER'], pid);
  // 14/12: nhân sự văn phòng điều hành chỉ người có quyền hồ sơ nhân viên toàn chuỗi thêm, sửa (máy chủ kiểm lại)
  const canHq = me.roles.some((r) => r.role === 'ADMIN' && r.propertyId === null) || !!me.perms?.some((p) => p.propertyId === null && p.codes.includes('HR.EMPLOYEE'));
  const tab: Tab = (TABS.some(([k]) => k === sp.tab) ? sp.tab : 'roster') as Tab;
  const today = vnToday();
  const href = (patch: Partial<SP>) => `/hr?${new URLSearchParams(Object.entries({ tab, property: pid, ...patch }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Nhân sự" description="Xếp ca theo tuần, chấm công theo ngày, duyệt nghỉ phép, khoá bảng công cuối tháng để tính lương." />
      <PropertyChips items={allowed} active={pid} href={(id) => `/hr?tab=${tab}&property=${id}`} />
      <LinkTabs active={tab} items={TABS.map(([k, label]) => ({ key: k, label, href: `/hr?tab=${k}&property=${pid}` }))} />
      {tab === 'roster' && <RosterTab pid={pid} week={sp.week && DATE.test(sp.week) ? mondayOf(sp.week) : mondayOf(today)} href={href} canEdit={canEdit} />}
      {tab === 'attendance' && <AttendanceTab pid={pid} date={sp.date && DATE.test(sp.date) ? sp.date : today} href={href} canEdit={canEdit} />}
      {tab === 'leave' && <LeaveTab pid={pid} status={sp.status} href={href} canEdit={canEdit} me={me} />}
      {tab === 'timesheet' && <TimesheetTab pid={pid} month={sp.month && MONTH.test(sp.month) ? sp.month : today.slice(0, 7)} href={href} canEdit={canEdit} isManager={isManager} props={props} />}
      {tab === 'overtime' && <OvertimeTab pid={pid} isManager={isManager} props={props} />}
      {tab === 'sop' && <SopTab pid={pid} isManager={isManager} />}
      {tab === 'training' && <TrainingTab pid={pid} year={sp.month && /^\d{4}$/.test(sp.month) ? Number(sp.month) : Number(today.slice(0, 4))} href={href} canEdit={canEdit} />}
      {tab === 'org' && <OrgTab />}
      {tab === 'hq' && <HqTab pid={pid} props={props} canHq={canHq} />}
      {tab === 'staff' && <StaffTab pid={pid} canEdit={canEdit} canHq={canHq} />}
      {tab === 'shifts' && <ShiftsTab pid={pid} canEdit={canEdit} />}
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
  return <RosterGrid key={week} pid={pid} view={view} canEdit={canEdit} prev={href({ week: addDaysIso(week, -7) })} next={href({ week: addDaysIso(week, 7) })} />;
}

async function AttendanceTab({ pid, date, href, canEdit }: { pid: string; date: string; href: (p: Partial<SP>) => string; canEdit: boolean }) {
  const d = await api<DailyAttendance>(`/properties/${pid}/attendance?date=${date}`);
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
        <TableHeader><TableRow><TableHead>Nhân viên</TableHead><TableHead>Ca</TableHead><TableHead>Vào</TableHead><TableHead>Ra</TableHead><TableHead className="text-right">Muộn / sớm</TableHead><TableHead className="text-right">Công</TableHead><TableHead>Trạng thái</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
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
                <TableCell>{r.leave ? <Badge variant="secondary">Phép {r.leave.typeCode}{r.leave.halfDay ? ' ½' : ''}</Badge> : a ? <Badge variant={a.status === 'ABSENT' ? 'destructive' : a.status === 'PRESENT' ? 'default' : 'secondary'}>{a.code ? `${a.code} · ${attendanceCode(a.code)?.label ?? ''}` : ATT_VI[a.status]}</Badge> : null}</TableCell>
                <TableCell className="text-right">{canEdit && <AttendanceDialog pid={pid} date={date} employee={r.employee} current={a} locked={d.locked} />}</TableCell>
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
          <TableHeader><TableRow><TableHead>Nhân viên</TableHead><TableHead>Loại</TableHead><TableHead>Thời gian</TableHead><TableHead className="text-right">Ngày</TableHead><TableHead>Lý do</TableHead><TableHead>Trạng thái</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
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

async function TimesheetTab({ pid, month, href, canEdit, isManager, props }: { pid: string; month: string; href: (p: Partial<SP>) => string; canEdit: boolean; isManager: boolean; props: Property[] }) {
  const ts = await api<TimesheetView>(`/properties/${pid}/timesheet?month=${month}`);
  const sum = (k: 'workDays' | 'otHours' | 'paidLeave' | 'unpaidLeave' | 'absentDays') => ts.rows.reduce((s, r) => s + r[k], 0);
  const days: string[] = [];
  for (let d = ts.from; d <= ts.to; d = addDaysIso(d, 1)) days.push(d);
  const coded = ts.rows.filter((r) => r.codes && Object.keys(r.codes).length);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Nav prev={href({ month: shiftMonth(month, -1) })} next={href({ month: shiftMonth(month, 1) })} label={`Tháng ${month.slice(5)}/${month.slice(0, 4)}`} />
        <div className="flex flex-wrap items-start gap-2">
          {canEdit && <ImportAttendanceDialog props={props} />}
          {canEdit && <LockButton pid={pid} month={month} locked={ts.locked} canUnlock={isManager} />}
        </div>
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
      {coded.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Bảng công theo ký hiệu</h3>
          <div className="overflow-x-auto rounded-md border">
            <table className="text-xs tabular-nums">
              <thead className="bg-muted/50"><tr><th className="sticky left-0 bg-muted p-1.5 text-left">Nhân viên</th>{days.map((d) => <th key={d} className={cn('min-w-8 p-1 text-center font-normal', new Date(`${d}T00:00:00Z`).getUTCDay() === 0 && 'text-destructive')}>{Number(d.slice(8))}<div className="text-xs text-muted-foreground">{WEEKDAY[new Date(`${d}T00:00:00Z`).getUTCDay()]}</div></th>)}<th className="p-1.5 text-right">Công</th></tr></thead>
              <tbody>
                {coded.map((r) => (
                  <tr key={r.employee.id} className="border-t">
                    <td className="sticky left-0 whitespace-nowrap bg-background p-1.5">{r.employee.code} {r.employee.fullName}</td>
                    {days.map((d) => {
                      const c = r.codes?.[d];
                      const a = attendanceCode(c?.split('+')[0]);
                      return <td key={d} title={a?.label} className={cn('p-1 text-center', a?.group === 'OFF' && 'text-muted-foreground', a?.group === 'LEAVE' && 'bg-warning/10', a?.holiday && 'font-semibold')}>{c ?? ''}</td>;
                    })}
                    <td className="p-1.5 text-right font-medium">{r.workDays.toLocaleString('vi-VN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{ATTENDANCE_CODES.map((c) => `${c.code}: ${c.label}`).join(' · ')}</p>
        </div>
      )}
    </div>
  );
}

/** 15/12: khối văn phòng điều hành tại tổng công ty: 7 phòng ban, nhân sự mọi đơn vị trả lương. Chỉ người có quyền hồ sơ nhân viên toàn chuỗi. */
async function HqTab({ pid, props, canHq }: { pid: string; props: Property[]; canHq: boolean }) {
  if (!canHq) return <EmptyState title="Chỉ nhân sự toàn chuỗi xem được khối văn phòng điều hành" description="Cần quyền Hồ sơ nhân viên (HR.EMPLOYEE) ở phạm vi toàn chuỗi. Quản trị gán ở Quản trị > Chức danh." />;
  const [emps, grades] = await Promise.all([api<Employee[]>('/hq-employees'), api<ScGrade[]>('/sc-grades')]);
  const active = emps.filter((e) => e.status !== 'TERMINATED');
  const unit = (id: string) => props.find((p) => p.id === id)?.shortName ?? props.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Văn phòng điều hành tại tổng công ty gồm Ban điều hành, trưởng phòng và nhân viên của {HQ_DEPARTMENTS.length} phòng ban. Mỗi người vẫn gắn một đơn vị trả lương (cơ sở đang chọn khi thêm mới), không chia phí phục vụ, tiền tip của cơ sở.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Nhân sự văn phòng" value={active.length} />
        <Stat label="Ban điều hành" value={active.filter((e) => e.orgLevel === 'EXECUTIVE').length} />
        <Stat label="Trưởng phòng" value={active.filter((e) => e.orgLevel === 'HEAD').length} />
        <Stat label="Phòng ban chưa có người" value={HQ_DEPARTMENTS.filter((d) => !active.some((e) => e.department === d.code)).length} />
      </div>
      <Table>
        <TableHeader><TableRow><TableHead className="max-lg:min-w-[12rem]">Phòng ban</TableHead><TableHead>Mã</TableHead><TableHead>Họ tên</TableHead><TableHead>Cấp</TableHead><TableHead>Chức danh</TableHead><TableHead>Đơn vị trả lương</TableHead><TableHead>Trạng thái</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
        <TableBody>
          {HQ_DEPARTMENTS.flatMap((d) => {
            const list = emps.filter((e) => e.department === d.code);
            if (!list.length) return [<TableRow key={d.code}><TableCell className="font-medium">{d.name}</TableCell><TableCell colSpan={7} className="text-muted-foreground">Chưa có nhân sự</TableCell></TableRow>];
            return list.map((e, i) => (
              <TableRow key={e.id} className={cn(e.status === 'TERMINATED' && 'text-muted-foreground')}>
                <TableCell className="font-medium">{i === 0 ? d.name : ''}</TableCell>
                <TableCell>{e.code}</TableCell>
                <TableCell><Link className="underline-offset-2 hover:underline" href={`/hr/employees/${e.id}`}>{e.fullName}</Link></TableCell>
                <TableCell className="whitespace-nowrap">{levelLabel(e.orgUnit, e.orgLevel)}</TableCell>
                <TableCell>{e.position}<EmployeeOrgEdit id={e.id} unit={e.orgUnit} level={e.orgLevel} department={e.department} position={e.position} canHq /></TableCell>
                <TableCell>{unit(e.propertyId)}</TableCell>
                <TableCell><EmployeeStatus id={e.id} status={e.status} /></TableCell>
                <TableCell className="text-right"><Link className="text-sm underline-offset-2 hover:underline" href={`/hr/employees/${e.id}`}>Hồ sơ, hợp đồng</Link></TableCell>
              </TableRow>
            ));
          })}
        </TableBody>
      </Table>
      <EmployeeForm propertyId={pid} grades={grades} canHq initialUnit="HQ" />
      <p className="text-xs text-muted-foreground">Chuyển một nhân viên đang ở cơ sở sang văn phòng điều hành: mở tab Nhân viên của cơ sở trả lương, sửa khối, cấp, phòng ban của người đó.</p>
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
        <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead className="max-lg:min-w-[11rem]">Họ tên</TableHead><TableHead>Cấp</TableHead><TableHead className="max-lg:min-w-[7rem]">Bộ phận</TableHead><TableHead className="max-lg:min-w-[9rem]">Chức danh</TableHead><TableHead>Vào làm</TableHead><TableHead>Trạng thái</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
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

async function ShiftsTab({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const shifts = await api<WorkShift[]>(`/properties/${pid}/work-shifts`);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">Ca mẫu: sáng, chiều, đêm, hành chính và mã ca theo ký hiệu công ty (W, W/2, N, N/2). Sửa giờ theo thực tế từng cơ sở.</p>{canEdit && <ShiftDialog pid={pid} />}</div>
      <Table>
        <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead className="max-lg:min-w-[10rem]">Tên</TableHead><TableHead className="max-lg:min-w-[7rem]">Giờ</TableHead><TableHead className="text-right">Nghỉ giữa ca</TableHead><TableHead className="text-right">Số công</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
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
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Ký hiệu chấm công của công ty</h3>
        <p className="text-sm text-muted-foreground">Dùng khi chấm tay và khi nhập bảng công từ Excel. Ký hiệu đi làm xếp vào mã ca cùng tên (W, W/2, N, N/2). Ô &quot;W+3&quot; là làm đủ ngày kèm 3 giờ tăng ca.</p>
        <Table>
          <TableHeader><TableRow><TableHead>Ký hiệu</TableHead><TableHead>Ý nghĩa</TableHead><TableHead className="text-right">Số công</TableHead><TableHead>Tính lương</TableHead><TableHead>Mã ca</TableHead></TableRow></TableHeader>
          <TableBody>
            {ATTENDANCE_CODES.map((c) => (
              <TableRow key={c.code}>
                <TableCell className="font-medium">{c.code}</TableCell>
                <TableCell>{c.label}<span className="text-xs text-muted-foreground"> · {c.en}</span></TableCell>
                <TableCell className="text-right tabular-nums">{c.workDays}</TableCell>
                <TableCell>{c.group === 'WORK' ? (c.holiday ? 'Ngày công, làm lễ trả ít nhất 300%' : c.night ? 'Ngày công, phụ cấp làm đêm' : 'Ngày công') : c.paid ? 'Nghỉ có lương' : c.group === 'OFF' ? 'Không tính công' : 'Không lương / BHXH chi trả'}</TableCell>
                <TableCell>{c.shift ?? (c.group === 'OFF' ? 'Nghỉ tuần' : '')}</TableCell>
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
          <TableHeader><TableRow><TableHead>Nhân viên</TableHead><TableHead>Khoá / chứng chỉ</TableHead><TableHead>Thời gian</TableHead><TableHead className="text-right">Giờ</TableHead><TableHead className="text-right">Chi phí</TableHead><TableHead>Kết quả</TableHead><TableHead>Hạn</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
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
