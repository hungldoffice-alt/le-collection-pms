import type { LeaveType, MyWork, PayslipLine } from '@/lib/api';
import Link from 'next/link';
import { api } from '@/lib/server-api';
import { ui } from '@/lib/ui';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import { dmy } from '@/lib/format';
import { LEAVE_STATUS_VI, WEEKDAY } from '../hr/labels';
import { ClockButtons, LeaveActions, LeaveDialog } from '../hr/hr-client';
import { PayslipCard } from '../payroll/payslip';

/** Của tôi: tự chấm công vào/ra, lịch ca 2 tuần tới, phép năm, đơn nghỉ, phiếu lương. Thiết kế cho điện thoại. */
export default async function MePage() {
  const [w, types, slips] = await Promise.all([api<MyWork>('/me/work'), api<LeaveType[]>('/leave-types'), api<PayslipLine[]>('/me/payslips').catch(() => [] as PayslipLine[])]);
  if (!w.employee) return <><h1 className="sr-only">Trang của tôi</h1><EmptyState title="Tài khoản chưa gắn với hồ sơ nhân viên" description="Nhờ nhân sự hoặc quản lý gắn tài khoản của bạn vào hồ sơ để tự chấm công và xin nghỉ." action={<span className="flex gap-2"><Link href="/me/access" className={ui.ghost}>Xem quyền của tôi</Link><Link href="/me/security" className={ui.ghost}>Bảo mật đăng nhập</Link></span>} /></>;
  const todayAtt = w.attendance?.find((a) => a.checkIn && !a.checkOut) ?? w.attendance?.find((a) => a.date === w.today);
  const open = !!(todayAtt?.checkIn && !todayAtt.checkOut);
  const todayShift = w.roster?.find((r) => r.date === w.today);
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <PageHeader title={w.employee.fullName} description={`${w.employee.code} · ${w.employee.position}`} actions={<><Link href="/me/security" className={ui.ghost}>Bảo mật đăng nhập</Link><Link href="/me/access" className={ui.ghost}>Quyền của tôi</Link></>} />
      <section className="space-y-3 rounded-lg border p-4">
        <p className="text-sm">Hôm nay {dmy(w.today!)}: {todayShift?.kind === 'OFF' ? 'nghỉ tuần' : todayShift?.shift ? `${todayShift.shift.name} ${todayShift.shift.startTime}–${todayShift.shift.endTime}` : 'chưa xếp ca'}</p>
        {todayAtt?.checkIn && <p className="text-sm text-muted-foreground">Vào {todayAtt.checkIn}{todayAtt.checkOut ? `, ra ${todayAtt.checkOut}` : ''}{todayAtt.lateMinutes ? `, muộn ${todayAtt.lateMinutes} phút` : ''}</p>}
        <ClockButtons open={open} />
      </section>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Phép năm còn" value={w.balance?.remaining ?? 0} sub={`được ${w.balance?.entitled ?? 0}, đã nghỉ ${w.balance?.used ?? 0}`} />
        <Stat label="Đơn chờ duyệt" value={w.leaves?.filter((l) => l.status === 'SUBMITTED').length ?? 0} />
        {!!w.comp?.earned && <Stat label="Nghỉ bù còn" value={w.comp.remaining} sub={w.comp.nextExpiry ? `hết hạn sớm nhất ${dmy(w.comp.nextExpiry)}` : undefined} />}
      </div>
      <section className="space-y-2">
        <h2 className="font-semibold">Lịch ca 2 tuần tới</h2>
        {w.roster?.length ? (
          <ul className="divide-y rounded-lg border text-sm">
            {w.roster.map((r) => <li key={r.date} className="flex justify-between px-3 py-2"><span>{WEEKDAY[new Date(`${r.date}T00:00:00Z`).getUTCDay()]} {dmy(r.date)}</span><span className="tabular-nums">{r.kind === 'OFF' ? 'Nghỉ' : r.shift ? `${r.shift.code} ${r.shift.startTime}–${r.shift.endTime}` : ''}</span></li>)}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Chưa có lịch.</p>}
      </section>
      <section className="space-y-2">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Đơn nghỉ của tôi</h2><LeaveDialog types={types} self /></div>
        <ul className="divide-y rounded-lg border text-sm">
          {w.leaves?.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-2 px-3 py-2">
              <div><div>{l.typeName}: {dmy(l.fromDate)}{l.toDate !== l.fromDate ? ` – ${dmy(l.toDate)}` : ''} ({Number(l.days)} ngày)</div><div className="text-xs text-muted-foreground">{l.reason}</div></div>
              <div className="flex flex-col items-end gap-1"><Badge variant={l.status === 'APPROVED' ? 'default' : l.status === 'SUBMITTED' ? 'secondary' : 'outline'}>{LEAVE_STATUS_VI[l.status]}</Badge>{l.status === 'SUBMITTED' && <LeaveActions id={l.id} status={l.status} canDecide={false} canCancel />}</div>
            </li>
          ))}
          {!w.leaves?.length && <li className="px-3 py-2 text-muted-foreground">Chưa có đơn nghỉ.</li>}
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Phiếu lương</h2>
        {slips.length ? slips.map((l, i) => (
          <details key={l.id} open={i === 0} className="rounded-lg border p-3">
            <summary className="flex cursor-pointer justify-between text-sm"><span>Tháng {l.run!.month.slice(5)}/{l.run!.month.slice(0, 4)}</span><span className="font-semibold tabular-nums">{Number(l.net).toLocaleString('vi-VN')} đ</span></summary>
            <div className="mt-3"><PayslipCard l={l} month={l.run!.month} /></div>
          </details>
        )) : <p className="text-sm text-muted-foreground">Chưa có phiếu lương đã duyệt.</p>}
      </section>
    </div>
  );
}
