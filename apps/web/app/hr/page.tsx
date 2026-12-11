import Link from 'next/link';
import type { DailyAttendance, Employee, LeaveRequestRow, LeaveType, Me, Property, RosterView, ScGrade, TimesheetView, WorkShift } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EmployeeForm, EmployeeStatus } from '../sc/sc-client';
import { addDaysIso, ATT_VI, LEAVE_STATUS_VI, mondayOf, vnToday, WEEKDAY } from './labels';
import { AttendanceDialog, LeaveActions, LeaveDialog, LockButton, RosterGrid, ShiftDialog } from './hr-client';

const TABS = [
  ['roster', 'Lịch ca'],
  ['attendance', 'Chấm công'],
  ['leave', 'Nghỉ phép'],
  ['timesheet', 'Bảng công'],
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
export default async function HrPage({ searchParams: sp }: { searchParams: SP }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const roleAt = (roles: string[], pid: string) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid)));
  const allowed = props.filter((p) => roleAt(['MANAGER', 'ACCOUNTANT', 'HR', 'VIEWER'], p.id));
  const pid = allowed.some((p) => p.id === sp.property) ? sp.property! : allowed[0]?.id;
  if (!pid) return <EmptyState title="Bạn không có quyền nhân sự" description="Xem lịch ca và xin nghỉ của bạn ở mục Của tôi." action={<Link className="underline" href="/me">Mở Của tôi</Link>} />;
  const canEdit = roleAt(['MANAGER', 'HR'], pid);
  const isManager = roleAt(['MANAGER'], pid);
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
      {tab === 'timesheet' && <TimesheetTab pid={pid} month={sp.month && MONTH.test(sp.month) ? sp.month : today.slice(0, 7)} href={href} canEdit={canEdit} isManager={isManager} />}
      {tab === 'staff' && <StaffTab pid={pid} canEdit={canEdit} />}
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
  return (
    <div className="space-y-3">
      <Nav prev={href({ week: addDaysIso(week, -7) })} next={href({ week: addDaysIso(week, 7) })} label={`Tuần ${dmy(week)} – ${dmy(addDaysIso(week, 6))}`} />
      {view.employees.length === 0 ? <EmptyState title="Chưa có nhân viên" description="Thêm nhân viên ở tab Nhân viên trước khi xếp ca." /> : <RosterGrid key={week} pid={pid} view={view} canEdit={canEdit} />}
    </div>
  );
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
                <TableCell>{r.leave ? <Badge variant="secondary">Phép {r.leave.typeCode}{r.leave.halfDay ? ' ½' : ''}</Badge> : a ? <Badge variant={a.status === 'ABSENT' ? 'destructive' : a.status === 'PRESENT' ? 'default' : 'secondary'}>{ATT_VI[a.status]}</Badge> : null}</TableCell>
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
        {canEdit && <LeaveDialog employees={emps.filter((e) => e.status !== 'TERMINATED')} types={types} />}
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

async function StaffTab({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const [emps, grades] = await Promise.all([api<Employee[]>(`/properties/${pid}/employees`), api<ScGrade[]>('/sc-grades')]);
  return (
    <div className="space-y-4">
      {canEdit && <EmployeeForm propertyId={pid} grades={grades} />}
      <Table>
        <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Họ tên</TableHead><TableHead>Bộ phận</TableHead><TableHead>Chức danh</TableHead><TableHead>Vào làm</TableHead><TableHead>Trạng thái</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {emps.map((e) => (
            <TableRow key={e.id}>
              <TableCell>{e.code}</TableCell>
              <TableCell className="font-medium"><Link className="underline-offset-2 hover:underline" href={`/hr/employees/${e.id}`}>{e.fullName}</Link></TableCell>
              <TableCell>{e.department}</TableCell>
              <TableCell>{e.position}</TableCell>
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
  );
}
