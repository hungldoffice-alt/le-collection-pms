'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { ATTENDANCE_CODES, attendanceCode, deptName, fmtDate } from '@lc/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { ChevronLeft, ChevronRight, Copy, Plus, Trash2, X } from 'lucide-react';
import { ActionBar, EmptyState } from '@/components/pms/layout';
import { useUnsavedChanges } from '@/components/pms/unsaved';
import type { Allowance, AttendanceRow, EmployeeProfile, LeaveType, RosterView, TrainingRecord, WorkShift } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { addDaysIso, CONTRACT_VI, TRAINING_KIND_VI, TRAINING_RESULT_VI, WEEKDAY } from './labels';
import { cancelLeave, clock, deleteTraining, grantComp, saveTraining, weekRoster, createContract, createShift, decideLeave, endContract, lockTimesheet, myLeave, requestLeave, saveRoster, setAttendance, updateProfile, updateShift } from './actions';
import { TimeInput } from '@/components/pms/time-input';

const digits = (v: string) => v.replace(/\D/g, '');

function useAct() {
  const router = useRouter();
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const go = <T,>(fn: () => Promise<{ error?: string; data?: T }>, after?: (d: T) => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) return setErr(r.error);
      after?.(r.data as T);
      router.refresh();
    });
  const note = err ? <Alert variant="destructive" className="text-sm">{err}</Alert> : msg ? <Alert className="text-sm">{msg}</Alert> : null;
  return { go, pending, note, setErr, setMsg };
}

// ------------------------------------------------------------ lịch phân ca

type Cell = { kind: 'SHIFT' | 'OFF'; shiftId: string | null } | null;
/** Màu ô ca theo thứ tự ca của cơ sở (bảng màu 2.0, không dùng màu ngoài token) */
const SHIFT_CLS = ['bg-primary/15 text-primary', 'bg-warning/15 text-warning', 'bg-foreground/80 text-background', 'bg-info/15 text-info', 'bg-success/15 text-success', 'bg-gold-soft text-gold-deep'];
const OFF_CLS = 'bg-secondary text-muted-foreground';
const WEEKDAY_FULL = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const dayNo = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Lưới xếp ca một tuần. Máy tính: chọn ca trên bảng màu rồi chạm hoặc kéo qua các ô. Điện thoại: chọn ngày, chạm ô của từng người.
 * Lưu một lần cho cả lưới; chép lịch tuần trước chỉ điền ô còn trống, ghi đè thì hỏi lại kèm số ô.
 */
export function RosterGrid({ pid, view, canEdit, prev, next }: { pid: string; view: RosterView; canEdit: boolean; prev: string; next: string }) {
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysIso(view.from, i)), [view.from]);
  const key = (e: string, d: string) => `${e}|${d}`;
  const init = useMemo(() => new Map(view.cells.map((c) => [key(c.employeeId, c.date), { kind: c.kind, shiftId: c.shiftId } as Cell])), [view.cells]);
  const [grid, setGrid] = useState(init);
  const [dirty, setDirty] = useState(new Set<string>());
  const { go, pending, note, setErr, setMsg } = useAct();
  const shifts = view.shifts.filter((s) => s.isActive);
  const cls = (sid: string) => SHIFT_CLS[Math.max(0, view.shifts.findIndex((s) => s.id === sid)) % SHIFT_CLS.length];
  const val = (c: Cell | undefined) => (!c ? '' : c.kind === 'OFF' ? 'OFF' : (c.shiftId ?? ''));
  const cell = (v: string): Cell => (v === '' ? null : v === 'OFF' ? { kind: 'OFF', shiftId: null } : { kind: 'SHIFT', shiftId: v });
  const name = (v: string) => (v === 'OFF' ? 'Nghỉ' : view.shifts.find((s) => s.id === v)?.name ?? '');
  // công cụ đang chọn trên bảng màu: mã ca, 'OFF' (nghỉ) hoặc '' (xoá ô)
  const [tool, setTool] = useState(shifts[0]?.id ?? 'OFF');
  const [painting, setPainting] = useState(false);
  const [today, setToday] = useState(days[0]);
  const [conflicts, setConflicts] = useState<{ k: string; v: string }[]>([]);
  useEffect(() => {
    const t = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    if (days.includes(t)) setToday(t);
    const up = () => setPainting(false);
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, [days]);
  useUnsavedChanges(dirty.size > 0, 'Lịch ca');
  const apply = (changes: { k: string; v: string }[]) => {
    const g = new Map(grid);
    const dt = new Set(dirty);
    for (const { k, v } of changes) {
      if (val(g.get(k)) === v) continue;
      g.set(k, cell(v));
      if (val(init.get(k)) === v) dt.delete(k); else dt.add(k);
    }
    setGrid(g);
    setDirty(dt);
  };
  const set = (e: string, d: string, v: string) => apply([{ k: key(e, d), v }]);
  const onLeave = (e: string, d: string) => view.leaves.find((l) => l.employeeId === e && l.fromDate <= d && l.toDate >= d);
  const count = (d: string, sid: string) => view.employees.filter((e) => val(grid.get(key(e.id, d))) === sid).length;
  const save = () =>
    go(
      () => saveRoster(pid, [...dirty].map((k) => { const [employeeId, date] = k.split('|'); const c = grid.get(k); return { employeeId, date, kind: c?.kind ?? null, ...(c?.shiftId ? { shiftId: c.shiftId } : {}) }; })),
      () => { setDirty(new Set()); setConflicts([]); },
    );
  /** Chép tuần trước: điền ô còn trống ngay; ô đang có ca khác thì hỏi lại kèm số ô. Chưa ghi gì cho tới khi bấm Lưu. */
  const copy = () =>
    go(() => weekRoster(pid, addDaysIso(view.from, -7)), (src) => {
      const mine = new Set(view.employees.map((e) => e.id));
      const active = new Set(shifts.map((s) => s.id));
      const fill: { k: string; v: string }[] = [];
      const clash: { k: string; v: string }[] = [];
      for (const c of src.cells) {
        if (!mine.has(c.employeeId) || (c.kind === 'SHIFT' && !active.has(c.shiftId ?? ''))) continue;
        const k = key(c.employeeId, addDaysIso(c.date, 7));
        const v = c.kind === 'OFF' ? 'OFF' : c.shiftId ?? '';
        const cur = val(grid.get(k));
        if (cur === '') fill.push({ k, v });
        else if (cur !== v) clash.push({ k, v });
      }
      apply(fill);
      setConflicts(clash);
      if (!src.cells.length) setErr('Tuần trước chưa có lịch ca để chép.');
      else setMsg(fill.length ? `Đã điền ${fill.length} ô trống theo tuần trước. Bấm Lưu lịch ca để ghi.` : clash.length ? 'Tuần này không còn ô trống để điền.' : 'Tuần này đã giống tuần trước, không có gì để chép.');
    });
  const pill = 'flex h-11 w-full items-center justify-center rounded-lg text-sm font-semibold';
  const empty = 'border border-dashed border-input text-muted-foreground';
  const Pill = ({ v }: { v: string }) => <span className={cn(pill, v === '' ? empty : v === 'OFF' ? OFF_CLS : cls(v))}>{v === '' ? <Plus className="size-4" aria-hidden /> : name(v)}</span>;
  const depts = [...new Set(view.employees.map((e) => e.department))];
  const dayLabel = (d: string) => `${WEEKDAY[dayNo(d)]} ${d.slice(8)}/${d.slice(5, 7)}`;
  const week = `${fmtDate(view.from)} đến ${fmtDate(days[6])}`;
  const step = cn(ui.ghost, 'w-11 shrink-0 px-0');

  return (
    <div className={cn('space-y-4', canEdit && 'pb-24 sm:pb-0')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          <Link className={step} href={prev} aria-label="Tuần trước"><ChevronLeft /></Link>
          <span className="min-w-0 flex-1 text-center text-sm font-semibold tabular-nums sm:px-2 sm:text-base">{week}</span>
          <Link className={step} href={next} aria-label="Tuần sau"><ChevronRight /></Link>
        </div>
        {canEdit && view.employees.length > 0 && (
          <div className="hidden gap-2 sm:flex">
            <button className={ui.ghost} disabled={pending} onClick={copy}><Copy className="size-4" aria-hidden />Chép lịch tuần trước</button>
            <GuardButton className={ui.primary} disabled={pending} blocked={(dirty.size === 0 && 'Chưa có thay đổi nào để lưu.')} onClick={save}>Lưu lịch ca{dirty.size ? ` (${dirty.size} ô)` : ''}</GuardButton>
          </div>
        )}
      </div>
      {note}
      {conflicts.length > 0 && (
        <Alert variant="warning" className="text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Còn {conflicts.length} ô tuần này đang xếp khác tuần trước. Ghi đè sẽ đổi {conflicts.length} ô đó theo tuần trước.</span>
            <span className="flex gap-2">
              <button className={ui.small} onClick={() => { apply(conflicts); setMsg(`Đã đổi ${conflicts.length} ô theo tuần trước. Bấm Lưu lịch ca để ghi.`); setConflicts([]); }}>Ghi đè {conflicts.length} ô</button>
              <button className={ui.small} onClick={() => setConflicts([])}>Giữ nguyên</button>
            </span>
          </div>
        </Alert>
      )}
      {view.employees.length === 0 ? <EmptyState title="Chưa có nhân viên" description="Thêm nhân viên ở tab Nhân viên trước khi xếp ca." action={canEdit ? <Link className={ui.ghost} href={`/hr?tab=staff&property=${pid}`}>Mở tab Nhân viên</Link> : undefined} /> : (
        <>
          {/* Máy tính: bảng màu ca + lưới cả tuần */}
          <div className="hidden space-y-4 md:block">
            {canEdit && (
              <div role="radiogroup" aria-label="Ca đang chọn để xếp" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2.5">
                <span className="px-2 text-sm font-semibold">Chọn ca, rồi chạm hoặc kéo qua các ô</span>
                {shifts.map((s) => <button key={s.id} type="button" role="radio" aria-checked={tool === s.id} onClick={() => setTool(s.id)} className={cn('h-11 rounded-lg px-4 text-sm ring-offset-2 ring-offset-card aria-checked:ring-2 aria-checked:ring-primary', cls(s.id))}><b>{s.name}</b> {s.startTime} đến {s.endTime}</button>)}
                <button type="button" role="radio" aria-checked={tool === 'OFF'} onClick={() => setTool('OFF')} className={cn('h-11 rounded-lg px-4 text-sm font-semibold ring-offset-2 ring-offset-card aria-checked:ring-2 aria-checked:ring-primary', OFF_CLS)}>Nghỉ</button>
                <button type="button" role="radio" aria-checked={tool === ''} onClick={() => setTool('')} className={cn(ui.ghost, 'ring-offset-2 ring-offset-card aria-checked:ring-2 aria-checked:ring-primary')}><X className="size-4" aria-hidden />Xoá ô</button>
              </div>
            )}
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className={cn('w-full min-w-[820px] table-fixed text-sm', painting && 'select-none')}>
                <thead className="bg-secondary text-xs">
                  <tr>
                    <th className="sticky left-0 z-10 w-52 bg-secondary px-3 py-3 text-left font-semibold">Nhân viên</th>
                    {days.map((d) => <th key={d} className="px-1 py-3 text-center font-semibold tabular-nums">{dayLabel(d)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {view.employees.map((e) => (
                    <tr key={e.id} className="border-t">
                      <td className="sticky left-0 z-10 bg-card px-3 py-2"><div className="truncate font-semibold">{e.fullName}</div><div className="truncate text-xs text-muted-foreground">{deptName(e.department)}{e.position ? `, ${lower(e.position)}` : ''}</div></td>
                      {days.map((d) => {
                        const lv = onLeave(e.id, d);
                        const k = key(e.id, d);
                        const v = val(grid.get(k));
                        return (
                          <td key={d} className="px-1.5 py-2 text-center">
                            {canEdit ? (
                              <button type="button" aria-label={`${e.fullName}, ${dayLabel(d)}: ${v ? name(v) : 'chưa xếp'}`}
                                className={cn(pill, 'transition-shadow hover:ring-2 hover:ring-primary/40', v === '' ? empty : v === 'OFF' ? OFF_CLS : cls(v), dirty.has(k) && 'ring-2 ring-primary')}
                                onPointerDown={(ev) => { if (ev.pointerType === 'mouse') { ev.preventDefault(); setPainting(true); set(e.id, d, tool); } }}
                                onPointerEnter={() => { if (painting) set(e.id, d, tool); }}
                                onClick={(ev) => { if (ev.detail === 0 || !painting) set(e.id, d, tool); }}
                              >{v === '' ? <Plus className="size-4" aria-hidden /> : name(v)}</button>
                            ) : v ? <Pill v={v} /> : <span className="text-muted-foreground">–</span>}
                            {lv && <div className="mt-0.5 text-xs text-muted-foreground">Phép {lv.typeCode}{lv.halfDay ? ', nửa ngày' : ''}</div>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr className="border-t text-xs">
                    <td className="sticky left-0 z-10 bg-card px-3 py-3 font-semibold">Số người mỗi ca</td>
                    {days.map((d) => <td key={d} className="px-1 py-3 text-center leading-5">{shifts.some((s) => count(d, s.id) > 0) ? shifts.filter((s) => count(d, s.id) > 0).map((s) => <div key={s.id}>{s.name} {count(d, s.id)}</div>) : <span className="text-muted-foreground">Chưa xếp</span>}</td>)}
                  </tr>
                </tbody>
              </table>
            </div>
            {canEdit && <p className="text-xs text-muted-foreground">Chép lịch tuần trước chỉ điền ô còn trống. Muốn ghi đè, màn hình hỏi lại và ghi rõ số ô sẽ đổi. Ô viền đậm là ô đã đổi, chưa lưu.</p>}
          </div>

          {/* Điện thoại, máy tính bảng dọc: chọn ngày, danh sách theo bộ phận */}
          <div className="space-y-3 md:hidden">
            <div role="radiogroup" aria-label="Ngày" className="grid grid-cols-7 gap-1.5">
              {days.map((d) => (
                <button key={d} type="button" role="radio" aria-checked={today === d} aria-label={`${WEEKDAY_FULL[dayNo(d)]} ${fmtDate(d)}`} onClick={() => setToday(d)} className="flex h-14 flex-col items-center justify-center rounded-lg border bg-card text-sm font-semibold aria-checked:border-primary aria-checked:bg-primary aria-checked:text-primary-foreground">
                  {WEEKDAY[dayNo(d)]}<span className="text-xs font-normal tabular-nums">{d.slice(8)}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="font-semibold">{WEEKDAY_FULL[dayNo(today)]} {fmtDate(today)}</h2>
              <p className="text-xs text-muted-foreground">{shifts.filter((s) => count(today, s.id) > 0).map((s, i) => `${i ? lower(s.name) : s.name} ${count(today, s.id)}`).join(', ') || 'Chưa xếp ai'}</p>
            </div>
            {depts.map((dep) => (
              <section key={dep} className="space-y-2">
                <h3 className="text-xs font-semibold text-muted-foreground">{deptName(dep)}</h3>
                {view.employees.filter((e) => e.department === dep).map((e) => {
                  const k = key(e.id, today);
                  const v = val(grid.get(k));
                  const lv = onLeave(e.id, today);
                  return (
                    <div key={e.id} className={cn('flex items-center justify-between gap-3 rounded-xl border bg-card p-3', dirty.has(k) && 'border-primary')}>
                      <div className="min-w-0"><div className="truncate font-semibold">{e.fullName}</div><div className="truncate text-xs text-muted-foreground">{e.position || deptName(dep)}{lv ? `, phép ${lv.typeCode}` : ''}</div></div>
                      <div className="relative w-28 shrink-0">
                        {v || canEdit ? <Pill v={v} /> : <span className="block text-center text-muted-foreground">–</span>}
                        {canEdit && (
                          <select aria-label={`Ca của ${e.fullName}, ${WEEKDAY_FULL[dayNo(today)]}`} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={v} onChange={(ev) => set(e.id, today, ev.target.value)}>
                            <option value="">Chưa xếp</option>
                            {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.startTime} đến {s.endTime}</option>)}
                            <option value="OFF">Nghỉ</option>
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
          {canEdit && (
            <ActionBar className="sm:hidden">
              <button className={ui.ghost} disabled={pending} onClick={copy}><Copy className="size-4" aria-hidden />Chép tuần trước</button>
              <GuardButton className={ui.primary} disabled={pending} blocked={(dirty.size === 0 && 'Chưa có thay đổi nào để lưu.')} onClick={save}>Lưu{dirty.size ? ` (${dirty.size} ô)` : ''}</GuardButton>
            </ActionBar>
          )}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------ chấm công

export function AttendanceDialog({ pid, date, employee, current, locked }: { pid: string; date: string; employee: { id: string; fullName: string }; current: AttendanceRow | null; locked: boolean }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ code: current?.code ?? '', status: current?.status === 'ABSENT' || current?.status === 'OFF' ? current.status : 'PRESENT', checkIn: current?.checkIn ?? '', checkOut: current?.checkOut ?? '', otMinutes: String(current?.otMinutes ?? ''), workDays: '', note: current?.note ?? '' });
  const { go, pending, note } = useAct();
  // ngày nghỉ theo đơn đã duyệt: sửa bằng huỷ đơn; ngày nghỉ ghi theo ký hiệu bảng công thì sửa được
  if (locked || (current?.status === 'LEAVE' && !current.code)) return null;
  const sym = attendanceCode(f.code);
  const status = sym ? (sym.status === 'LEAVE' ? 'PRESENT' : sym.status) : f.status;
  const present = sym ? sym.status === 'PRESENT' : f.status === 'PRESENT';
  // có ký hiệu đi làm thì giờ vào/ra không bắt buộc (bảng công công ty chỉ ghi ký hiệu)
  const ok = !present || !!sym || (f.checkIn && f.checkOut);
  const times = present && f.checkIn && f.checkOut ? { checkIn: f.checkIn, checkOut: f.checkOut } : {};
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.small}>{current ? 'Sửa' : 'Chấm tay'}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Chấm công {employee.fullName}</DialogTitle><DialogDescription>Ngày {date.split('-').reverse().join('/')}. Số công tính theo ca đã xếp; nhập số công nếu cần ghi đè.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">Ký hiệu chấm công<select className={ui.input} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })}><option value="">Không dùng ký hiệu (chấm theo giờ)</option>{ATTENDANCE_CODES.map((c) => <option key={c.code} value={c.code}>{c.code}: {c.label}</option>)}</select></label>
          {!sym && <label className="space-y-1 sm:col-span-2">Trạng thái<select className={ui.input} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as typeof f.status })}><option value="PRESENT">Đi làm</option><option value="ABSENT">Vắng không phép</option><option value="OFF">Nghỉ tuần / lễ</option></select></label>}
          {sym && <p className="text-xs text-muted-foreground sm:col-span-2">{sym.workDays ? `${sym.workDays} công` : 'Không tính công'}{sym.status === 'LEAVE' ? (sym.paid ? ', nghỉ có lương' : ', nghỉ không lương hoặc BHXH chi trả') : ''}{sym.night ? ', ca đêm' : ''}{sym.holiday ? ', làm ngày lễ' : ''}.</p>}
          {present && (
            <>
              <label className="space-y-1">Giờ vào<TimeInput className={ui.input} value={f.checkIn} onChange={(e) => setF({ ...f, checkIn: e.target.value })} /></label>
              <label className="space-y-1">Giờ ra<TimeInput className={ui.input} value={f.checkOut} onChange={(e) => setF({ ...f, checkOut: e.target.value })} /></label>
              <label className="space-y-1">Tăng ca (phút)<input className={ui.input} inputMode="numeric" value={f.otMinutes} onChange={(e) => setF({ ...f, otMinutes: digits(e.target.value) })} /></label>
              <label className="space-y-1">Số công (ghi đè)<input className={ui.input} inputMode="decimal" placeholder="Tự tính" value={f.workDays} onChange={(e) => setF({ ...f, workDays: e.target.value.replace(/[^\d.]/g, '') })} /></label>
            </>
          )}
          <label className="space-y-1 sm:col-span-2">Ghi chú<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        </div>
        {note}
        <DialogFooter>
          <GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={() => go(() => setAttendance(pid, { employeeId: employee.id, date, status, ...(sym ? { code: sym.code } : {}), ...(present ? { ...times, ...(f.otMinutes ? { otMinutes: Number(f.otMinutes) } : {}), ...(f.workDays ? { workDays: Number(f.workDays) } : {}) } : {}), ...(f.note ? { note: f.note } : {}) }), () => setOpen(false))}>Lưu chấm công</GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LockButton({ pid, month, locked, canUnlock }: { pid: string; month: string; locked: boolean; canUnlock: boolean }) {
  const { go, pending, note } = useAct();
  if (locked && !canUnlock) return null;
  return (
    <div className="space-y-2">
      <button className={locked ? ui.ghost : ui.primary} disabled={pending} onClick={() => go(() => lockTimesheet(pid, month, !locked))}>{locked ? 'Mở khoá bảng công' : `Khoá bảng công tháng ${month.slice(5)}/${month.slice(0, 4)}`}</button>
      {note}
    </div>
  );
}

// ------------------------------------------------------------ nghỉ phép

export function LeaveDialog({ employees, types, self }: { employees?: { id: string; code: string; fullName: string }[]; types: LeaveType[]; self?: boolean }) {
  const [open, setOpen] = useState(false);
  const blank = { employeeId: employees?.[0]?.id ?? '', typeCode: 'AL', fromDate: '', toDate: '', halfDay: false, reason: '' };
  const [f, setF] = useState(blank);
  const { go, pending, note, setErr } = useAct();
  const ok = (self || f.employeeId) && f.fromDate && (f.halfDay || f.toDate) && f.reason.trim().length >= 3;
  const body = { typeCode: f.typeCode, fromDate: f.fromDate, toDate: f.halfDay ? f.fromDate : f.toDate, halfDay: f.halfDay, reason: f.reason.trim() };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={ui.primary}>{self ? 'Xin nghỉ' : 'Tạo đơn nghỉ'}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{self ? 'Xin nghỉ' : 'Tạo đơn nghỉ'}</DialogTitle><DialogDescription>Ngày nghỉ tuần đã xếp lịch không bị tính. Đơn cần quản lý hoặc nhân sự duyệt.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          {!self && employees && <label className="space-y-1 sm:col-span-2">Nhân viên<select className={ui.input} value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.fullName}</option>)}</select></label>}
          <label className="space-y-1 sm:col-span-2">Loại nghỉ<select className={ui.input} value={f.typeCode} onChange={(e) => setF({ ...f, typeCode: e.target.value })}>{types.map((t) => <option key={t.code} value={t.code}>{t.name}{t.paid ? '' : ' (không lương)'}</option>)}</select></label>
          <label className="space-y-1">Từ ngày<DateInput className={ui.input} value={f.fromDate} onChange={(e) => setF({ ...f, fromDate: e.target.value })} /></label>
          {!f.halfDay && <label className="space-y-1">Đến ngày<DateInput className={ui.input} value={f.toDate} onChange={(e) => setF({ ...f, toDate: e.target.value })} /></label>}
          <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={f.halfDay} onChange={(e) => setF({ ...f, halfDay: e.target.checked })} /> Nghỉ nửa ngày</label>
          <label className="space-y-1 sm:col-span-2">Lý do<input className={ui.input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={() => go(() => (self ? myLeave(body) : requestLeave({ ...body, employeeId: f.employeeId })), () => { setOpen(false); setF(blank); })}>Gửi đơn</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LeaveActions({ id, status, canDecide, canCancel }: { id: string; status: string; canDecide: boolean; canCancel: boolean }) {
  const { go, pending, note } = useAct();
  return (
    <div className="flex flex-wrap justify-end gap-1">
      {canDecide && status === 'SUBMITTED' && (
        <>
          <button className={ui.small} disabled={pending} onClick={() => go(() => decideLeave(id, 'APPROVE'))}>Duyệt</button>
          <button className={ui.small} disabled={pending} onClick={() => go(() => decideLeave(id, 'REJECT'))}>Từ chối</button>
        </>
      )}
      {canCancel && (status === 'SUBMITTED' || status === 'APPROVED') && <button className={ui.small} disabled={pending} onClick={() => go(() => cancelLeave(id))}>Huỷ đơn</button>}
      {note}
    </div>
  );
}

// ------------------------------------------------------------ ca làm việc

export function ShiftDialog({ pid, shift }: { pid: string; shift?: WorkShift }) {
  const [open, setOpen] = useState(false);
  const init = { code: shift?.code ?? '', name: shift?.name ?? '', startTime: shift?.startTime ?? '06:00', endTime: shift?.endTime ?? '14:00', breakMinutes: String(shift?.breakMinutes ?? 30), workDays: shift ? String(Number(shift.workDays)) : '1', isActive: shift?.isActive ?? true };
  const [f, setF] = useState(init);
  const { go, pending, note } = useAct();
  const body = { name: f.name, startTime: f.startTime, endTime: f.endTime, breakMinutes: Number(f.breakMinutes || 0), workDays: Number(f.workDays || 1) };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={shift ? ui.small : ui.primary}>{shift ? 'Sửa' : 'Thêm ca'}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{shift ? `Sửa ca ${shift.code}` : 'Thêm ca làm việc'}</DialogTitle><DialogDescription>Giờ ra nhỏ hơn giờ vào là ca qua đêm.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Mã ca<input className={ui.input} disabled={!!shift} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_/-]/g, '') })} placeholder="S" /></label>
          <label className="space-y-1">Tên ca<input className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ca sáng" /></label>
          <label className="space-y-1">Giờ vào<TimeInput className={ui.input} value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} /></label>
          <label className="space-y-1">Giờ ra<TimeInput className={ui.input} value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} /></label>
          <label className="space-y-1">Nghỉ giữa ca (phút)<input className={ui.input} inputMode="numeric" value={f.breakMinutes} onChange={(e) => setF({ ...f, breakMinutes: digits(e.target.value) })} /></label>
          <label className="space-y-1">Số công của ca<input className={ui.input} inputMode="decimal" value={f.workDays} onChange={(e) => setF({ ...f, workDays: e.target.value.replace(/[^\d.]/g, '') })} /></label>
          {shift && <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Đang dùng</label>}
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!f.code && 'mã', f.name.length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => go(() => (shift ? updateShift(shift.id, { ...body, isActive: f.isActive }) : createShift(pid, { ...body, code: f.code })), () => setOpen(false))}>Lưu ca</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------ hồ sơ, hợp đồng

export function ProfileForm({ emp, canEdit }: { emp: EmployeeProfile; canEdit: boolean }) {
  const init = { gender: emp.gender ?? '', birthDate: emp.birthDate?.slice(0, 10) ?? '', idNumber: emp.idNumber ?? '', idIssuedOn: emp.idIssuedOn?.slice(0, 10) ?? '', address: emp.address ?? '', email: emp.email ?? '', taxCode: emp.taxCode ?? '', insuranceNo: emp.insuranceNo ?? '', bankName: emp.bankName ?? '', bankAccount: emp.bankAccount ?? '', dependents: String(emp.dependents ?? 0) };
  const [f, setF] = useState(init);
  const { go, pending, note, setMsg } = useAct();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  // Ô đang che (••••1234): bấm vào thì xoá trắng để nhập số mới; để trống thì giữ số cũ
  const unmask = (k: 'idNumber' | 'taxCode' | 'insuranceNo' | 'bankAccount') => () => f[k].includes('•') && setF((cur) => ({ ...cur, [k]: '' }));
  const save = () => {
    const body: Record<string, unknown> = { dependents: Number(f.dependents || 0) };
    for (const k of ['gender', 'birthDate', 'idNumber', 'idIssuedOn', 'address', 'email', 'taxCode', 'insuranceNo', 'bankName', 'bankAccount'] as const) if (f[k] && !f[k].includes('•')) body[k] = f[k];
    go(() => updateProfile(emp.id, body), () => setMsg('Đã lưu hồ sơ'));
  };
  return (
    <fieldset disabled={!canEdit} className="grid gap-3 text-sm sm:grid-cols-3">
      {emp.piiMasked && <p className="text-xs text-muted-foreground sm:col-span-3">CCCD, mã số thuế, số BHXH, số tài khoản chỉ hiện 4 số cuối, địa chỉ ẩn: cần quyền xem giấy tờ nhân viên (HR.EMPLOYEE.PII). Nhập số mới vào ô để thay, để nguyên thì giữ số cũ.</p>}
      <label className="space-y-1">Giới tính<select className={ui.input} value={f.gender} onChange={set('gender')}><option value="">Chưa nhập</option><option value="M">Nam</option><option value="F">Nữ</option><option value="O">Khác</option></select></label>
      <label className="space-y-1">Ngày sinh<DateInput className={ui.input} value={f.birthDate} onChange={set('birthDate')} /></label>
      <label className="space-y-1">Người phụ thuộc<input className={ui.input} inputMode="numeric" value={f.dependents} onChange={(e) => setF({ ...f, dependents: digits(e.target.value) })} /></label>
      <label className="space-y-1">Số CCCD<input className={ui.input} inputMode="numeric" value={f.idNumber} onFocus={unmask('idNumber')} placeholder={emp.piiMasked ? 'Để trống: giữ số cũ' : undefined} onChange={(e) => setF({ ...f, idNumber: digits(e.target.value) })} /></label>
      <label className="space-y-1">Ngày cấp<DateInput className={ui.input} value={f.idIssuedOn} onChange={set('idIssuedOn')} /></label>
      <label className="space-y-1">Mã số thuế cá nhân<input className={ui.input} inputMode="numeric" value={f.taxCode} onFocus={unmask('taxCode')} placeholder={emp.piiMasked ? 'Để trống: giữ số cũ' : undefined} onChange={(e) => setF({ ...f, taxCode: digits(e.target.value) })} /></label>
      <label className="space-y-1">Mã số BHXH<input className={ui.input} inputMode="numeric" value={f.insuranceNo} onFocus={unmask('insuranceNo')} placeholder={emp.piiMasked ? 'Để trống: giữ số cũ' : undefined} onChange={(e) => setF({ ...f, insuranceNo: digits(e.target.value) })} /></label>
      <label className="space-y-1">Ngân hàng<input className={ui.input} value={f.bankName} onChange={set('bankName')} placeholder="MB Bank" /></label>
      <label className="space-y-1">Số tài khoản<input className={ui.input} value={f.bankAccount} onFocus={unmask('bankAccount')} placeholder={emp.piiMasked ? 'Để trống: giữ số cũ' : undefined} onChange={(e) => setF({ ...f, bankAccount: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} /></label>
      <label className="space-y-1 sm:col-span-2">Địa chỉ<input className={ui.input} value={f.address} onChange={set('address')} /></label>
      <label className="space-y-1">Email<input type="email" className={ui.input} value={f.email} onChange={set('email')} /></label>
      {canEdit && <div className="sm:col-span-3"><button className={ui.primary} disabled={pending} onClick={save}>Lưu hồ sơ</button></div>}
      <div className="sm:col-span-3">{note}</div>
    </fieldset>
  );
}

export function ContractDialog({ employeeId }: { employeeId: string }) {
  const [open, setOpen] = useState(false);
  const blank = { contractNo: '', type: 'FIXED_TERM', startDate: '', endDate: '', baseSalary: '', insuranceSalary: '', workDaysPerMonth: '26', payBasis: 'MONTHLY', note: '' };
  const [f, setF] = useState(blank);
  const [allow, setAllow] = useState<Allowance[]>([]);
  const { go, pending, note } = useAct();
  const ok = f.contractNo && f.startDate && f.baseSalary && f.insuranceSalary && (f.type === 'INDEFINITE' || f.endDate) && allow.every((a) => a.code && a.name && a.amount);
  const submit = () => go(() => createContract(employeeId, { contractNo: f.contractNo, type: f.type, startDate: f.startDate, ...(f.endDate && f.type !== 'INDEFINITE' ? { endDate: f.endDate } : {}), baseSalary: f.baseSalary, insuranceSalary: f.insuranceSalary, workDaysPerMonth: Number(f.workDaysPerMonth || 26), payBasis: f.payBasis, allowances: allow, ...(f.note ? { note: f.note } : {}) }), () => { setOpen(false); setF(blank); setAllow([]); });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.primary}>Thêm hợp đồng</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Thêm hợp đồng lao động</DialogTitle><DialogDescription>Hợp đồng đang hiệu lực (nếu có) tự kết thúc vào ngày trước ngày bắt đầu hợp đồng mới.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Số hợp đồng<input className={ui.input} value={f.contractNo} onChange={(e) => setF({ ...f, contractNo: e.target.value.toUpperCase().replace(/[^A-Z0-9/_.-]/g, '') })} placeholder="HD-2026/015" /></label>
          <label className="space-y-1">Loại<select className={ui.input} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(CONTRACT_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="space-y-1">Ngày bắt đầu<DateInput className={ui.input} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
          {f.type !== 'INDEFINITE' && <label className="space-y-1">Ngày kết thúc<DateInput className={ui.input} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></label>}
          <label className="space-y-1">Cách trả lương<select className={ui.input} value={f.payBasis} onChange={(e) => setF({ ...f, payBasis: e.target.value })}><option value="MONTHLY">Lương tháng (chia công chuẩn)</option><option value="DAILY">Công nhật (đơn giá một công)</option></select></label>
          <label className="space-y-1">{f.payBasis === 'DAILY' ? 'Đơn giá một công (đ)' : 'Lương cơ bản (đ/tháng)'}<input className={ui.input} inputMode="numeric" value={f.baseSalary} onChange={(e) => setF({ ...f, baseSalary: digits(e.target.value) })} /></label>
          <label className="space-y-1">Lương đóng BHXH (đ)<input className={ui.input} inputMode="numeric" value={f.insuranceSalary} onChange={(e) => setF({ ...f, insuranceSalary: digits(e.target.value) })} /></label>
          <label className="space-y-1">Ngày công chuẩn/tháng<input className={ui.input} inputMode="numeric" value={f.workDaysPerMonth} onChange={(e) => setF({ ...f, workDaysPerMonth: digits(e.target.value) })} /></label>
          <label className="space-y-1">Ghi chú<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-medium">Phụ cấp</p>
          {allow.map((a, i) => (
            <div key={i} className="grid grid-cols-[6rem_1fr_8rem_auto_auto_auto] items-center gap-2">
              <input className={ui.input} placeholder="Mã" aria-label="Mã phụ cấp" value={a.code} onChange={(e) => setAllow(allow.map((x, j) => (j === i ? { ...x, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') } : x)))} />
              <input className={ui.input} placeholder="Tên" aria-label="Tên phụ cấp" value={a.name} onChange={(e) => setAllow(allow.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className={ui.input} placeholder="Số tiền" aria-label="Số tiền phụ cấp" inputMode="numeric" value={a.amount} onChange={(e) => setAllow(allow.map((x, j) => (j === i ? { ...x, amount: digits(e.target.value) } : x)))} />
              <label className="flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={a.taxable} onChange={(e) => setAllow(allow.map((x, j) => (j === i ? { ...x, taxable: e.target.checked } : x)))} /> Chịu thuế</label>
              <label className="flex items-center gap-1 whitespace-nowrap" title="Số tiền là đơn giá mỗi công, nhân số công hưởng lương (vd ăn trưa)"><input type="checkbox" checked={!!a.perDay} onChange={(e) => setAllow(allow.map((x, j) => (j === i ? { ...x, perDay: e.target.checked } : x)))} /> Theo công</label>
              <button type="button" className={ui.small} aria-label="Bỏ phụ cấp" onClick={() => setAllow(allow.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
            </div>
          ))}
          <button type="button" className={ui.small} onClick={() => setAllow([...allow, { code: '', name: '', amount: '', taxable: true }])}><Plus className="size-4" /> Thêm phụ cấp</button>
          {f.baseSalary && <p className="text-muted-foreground">Tổng thu nhập theo hợp đồng {money(BigInt(f.baseSalary) + allow.reduce((s, a) => s + BigInt(a.amount || '0'), 0n))} đ/tháng</p>}
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={submit}>Lưu hợp đồng</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EndContractButton({ id, today }: { id: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState(today);
  const { go, pending, note } = useAct();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={ui.small}>Kết thúc</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Kết thúc hợp đồng?</DialogTitle><DialogDescription>Hợp đồng chuyển sang đã kết thúc từ ngày chọn.</DialogDescription></DialogHeader>
        <DateInput aria-label="Ngày kết thúc hợp đồng" className={ui.input} value={d} onChange={(e) => setD(e.target.value)} />
        {note}
        <DialogFooter><button className={ui.danger} disabled={pending || !d} onClick={() => go(() => endContract(id, d), () => setOpen(false))}>Kết thúc hợp đồng</button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------ tự phục vụ

/** Vị trí điện thoại (nếu cho phép) kèm sai số, tối đa 6 giây; không có thì chấm theo mạng nội bộ / mã điểm chấm công */
const where = () =>
  new Promise<{ lat: number; lng: number; accuracy?: number } | undefined>((ok) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return ok(undefined);
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }), () => ok(undefined), { timeout: 6000, maximumAge: 60_000, enableHighAccuracy: true });
  });

export function ClockButtons({ open }: { open: boolean }) {
  const { go, pending, note, setMsg } = useAct();
  // Phase 70: mã 6 số đang hiện trên màn hình đặt tại cơ sở (khi cơ sở bắt buộc)
  const [code, setCode] = useState('');
  const cp = code.length === 6 ? code : undefined;
  return (
    <div className="space-y-2">
      <label className="block text-sm">Mã điểm chấm công (nếu cơ sở yêu cầu)
        <input className={cn(ui.input, 'mt-1 w-40 font-mono tracking-widest')} inputMode="numeric" autoComplete="off" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6 số" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <button className={cn(ui.primary, 'h-14 text-base')} disabled={pending || open} onClick={() => go(async () => clock('IN', await where(), cp), (d) => setMsg(`Đã chấm vào lúc ${d.time}${d.lateMinutes ? `, muộn ${d.lateMinutes} phút` : ''}`))}>Vào ca</button>
        <button className={cn(ui.ghost, 'h-14 text-base')} disabled={pending || !open} onClick={() => go(async () => clock('OUT', await where(), cp), (d) => setMsg(`Đã chấm ra lúc ${d.time}${d.otRequestedMinutes ? `, ${d.otRequestedMinutes} phút quá ca chờ quản lý duyệt tăng ca` : ''}`))}>Ra ca</button>
      </div>
      {note}
    </div>
  );
}

// ------------------------------------------------------------ nghỉ bù, đào tạo

/** Cộng ngày nghỉ bù khi nhân viên đi làm ngày nghỉ tuần / ngày lễ (thay cho tiền tăng ca ngày đó) */
export function CompDialog({ employees }: { employees: { id: string; code: string; fullName: string }[] }) {
  const [open, setOpen] = useState(false);
  const blank = { employeeId: employees[0]?.id ?? '', workDate: '', days: 1, reason: '', expiresOn: '' };
  const [f, setF] = useState(blank);
  const { go, pending, note, setErr } = useAct();
  const ok = f.employeeId && f.workDate && f.reason.trim().length >= 3;
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={ui.ghost}>Cộng nghỉ bù</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Cộng ngày nghỉ bù</DialogTitle><DialogDescription>Cho ngày nhân viên đi làm vào ngày nghỉ tuần hoặc ngày lễ và chọn nghỉ bù thay vì nhận tiền tăng ca. Ngày bù dùng bằng đơn nghỉ loại Nghỉ bù, mặc định hết hạn sau 90 ngày.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">Nhân viên<select className={ui.input} value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.fullName}</option>)}</select></label>
          <label className="space-y-1">Ngày đi làm<DateInput className={ui.input} value={f.workDate} onChange={(e) => setF({ ...f, workDate: e.target.value })} /></label>
          <label className="space-y-1">Số ngày bù<select className={ui.input} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })}><option value={1}>1 ngày</option><option value={0.5}>Nửa ngày</option></select></label>
          <label className="space-y-1 sm:col-span-2">Lý do<input className={ui.input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Làm Chủ nhật thay ca, làm ngày lễ…" /></label>
          <label className="space-y-1">Hạn dùng (tuỳ chọn)<DateInput className={ui.input} value={f.expiresOn} onChange={(e) => setF({ ...f, expiresOn: e.target.value })} /></label>
        </div>
        {note}
        <DialogFooter><GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={() => go(() => grantComp({ employeeId: f.employeeId, workDate: f.workDate, days: f.days, reason: f.reason.trim(), ...(f.expiresOn ? { expiresOn: f.expiresOn } : {}) }), () => { setOpen(false); setF(blank); })}>Cộng ngày bù</GuardButton></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TrainingDialog({ employees, record }: { employees: { id: string; code: string; fullName: string }[]; record?: TrainingRecord }) {
  const [open, setOpen] = useState(false);
  const blank = { employeeId: record?.employeeId ?? employees[0]?.id ?? '', kind: record?.kind ?? 'INTERNAL', title: record?.title ?? '', provider: record?.provider ?? '', startDate: record?.startDate ?? '', endDate: record?.endDate ?? '', hours: record ? String(Number(record.hours)) : '', cost: record && record.cost !== '0' ? record.cost : '', result: record?.result ?? '', certificateNo: record?.certificateNo ?? '', expiresOn: record?.expiresOn ?? '', note: record?.note ?? '' };
  const [f, setF] = useState(blank);
  const { go, pending, note, setErr } = useAct();
  const ok = f.employeeId && f.title.trim().length >= 2 && f.startDate;
  const body = {
    employeeId: f.employeeId, kind: f.kind, title: f.title.trim(), startDate: f.startDate,
    ...(f.provider.trim() ? { provider: f.provider.trim() } : {}), ...(f.endDate ? { endDate: f.endDate } : {}), ...(f.hours ? { hours: Number(f.hours) } : {}),
    ...(f.cost ? { cost: f.cost } : {}), ...(f.result ? { result: f.result } : {}), ...(f.certificateNo.trim() ? { certificateNo: f.certificateNo.trim() } : {}),
    ...(f.expiresOn ? { expiresOn: f.expiresOn } : {}), ...(f.note.trim() ? { note: f.note.trim() } : {}),
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); if (o) setF(blank); }}>
      <DialogTrigger className={record ? ui.small : ui.primary}>{record ? 'Sửa' : 'Thêm khoá đào tạo'}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{record ? 'Sửa hồ sơ đào tạo' : 'Thêm hồ sơ đào tạo'}</DialogTitle><DialogDescription>Chứng chỉ bắt buộc (an toàn thực phẩm, PCCC, sơ cứu…) có hạn sẽ được nhắc trước 60 ngày.</DialogDescription></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">Nhân viên<select className={ui.input} value={f.employeeId} disabled={!!record} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.fullName}</option>)}</select></label>
          <label className="space-y-1 sm:col-span-2">Tên khoá / chứng chỉ<input className={ui.input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="space-y-1">Loại<select className={ui.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind })}>{Object.entries(TRAINING_KIND_VI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="space-y-1">Đơn vị đào tạo<input className={ui.input} value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} /></label>
          <label className="space-y-1">Từ ngày<DateInput className={ui.input} value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
          <label className="space-y-1">Đến ngày<DateInput className={ui.input} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></label>
          <label className="space-y-1">Số giờ<input inputMode="decimal" className={ui.input} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value.replace(/[^\d.]/g, '') })} /></label>
          <label className="space-y-1">Chi phí (VND)<input inputMode="numeric" className={ui.input} value={groupDigits(f.cost)} onChange={(e) => setF({ ...f, cost: e.target.value.replace(/\D/g, '') })} /></label>
          <label className="space-y-1">Kết quả<select className={ui.input} value={f.result} onChange={(e) => setF({ ...f, result: e.target.value })}><option value="">Chưa có</option>{Object.entries(TRAINING_RESULT_VI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="space-y-1">Số chứng chỉ<input className={ui.input} value={f.certificateNo} onChange={(e) => setF({ ...f, certificateNo: e.target.value })} /></label>
          <label className="space-y-1">Hạn chứng chỉ<DateInput className={ui.input} value={f.expiresOn} onChange={(e) => setF({ ...f, expiresOn: e.target.value })} /></label>
          <label className="space-y-1 sm:col-span-2">Ghi chú<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        </div>
        {note}
        <DialogFooter>
          {record && <button className={ui.danger} disabled={pending} onClick={() => go(() => deleteTraining(record.id), () => setOpen(false))}>Xoá</button>}
          <GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={() => go(() => saveTraining(record?.id ?? null, body), () => setOpen(false))}>Lưu</GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
