'use client';
import { MonthInput } from '@/components/pms/month-input';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { useEffect, useState, useTransition } from 'react';
import { vnd, type ScGrade, type ScPeriod } from '@/lib/api';
import { cn } from '@/lib/utils';
import { approve, createEmployee, createPeriod, recompute, recordTip, saveEntries, saveWeights, updateEmployee, voidTip } from './actions';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { deptsOf, LEVELS_BY_UNIT, levelLabel, standardTitle, type OrgLevel, type OrgUnit } from '@lc/shared';

const input = ui.input;
const primary = ui.primary;
const ghost = ui.ghost;

export function NewPeriod({ propertyId, defaultMonth }: { propertyId: string; defaultMonth: string }) {
  const [month, setMonth] = useState(defaultMonth);
  const [retain, setRetain] = useState('0');
  const [basis, setBasis] = useState<'DAYS' | 'HOURS'>('DAYS');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Tạo kỳ chia</div>
      <MonthInput aria-label="Tháng" required value={month} onChange={(e) => setMonth(e.target.value)} />
      <label className="flex items-center gap-2">Giữ lại <input type="text" inputMode="decimal" value={retain} onChange={(e) => setRetain(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} className={cn(input, 'w-20 text-right')} />%</label>
      <label className="block text-xs">Cách chia
        <select value={basis} onChange={(e) => setBasis(e.target.value as 'DAYS' | 'HOURS')} className={cn(input, 'block')}>
          <option value="DAYS">Theo ngày công (nhập tay)</option>
          <option value="HOURS">Theo giờ công đã chấm × trọng số bộ phận</option>
        </select>
      </label>
      <GuardButton disabled={pending || !(Number(retain) >= 0 && Number(retain) <= 100)} missing={[!month && 'tháng']} className={cn(primary, 'w-full')} onClick={() => start(async () => {
        const r = await createPeriod(propertyId, month, Number(retain) || 0, basis);
        if (r?.error) setErr(r.error);
      })}>Tạo và tính quỹ</GuardButton>
      {err && <p className="text-destructive">{err}</p>}
    </div>
  );
}

export function PeriodTable({ period, canEdit }: { period: ScPeriod; canEdit: boolean }) {
  // Ô nhập giữ dạng chữ để xoá, gõ lại tự do; chỉ đổi sang số khi lưu. Ngày công từ máy chủ là số thập phân dạng chữ ("26.0").
  const init = () => Object.fromEntries(period.entries.map((e) => [e.employeeId, { workDays: String(Number(e.workDays)), kpiPct: String(e.kpiBp / 100), note: e.note ?? '' }]));
  const [rows, setRows] = useState(init);
  // Kỳ chia vừa lưu, cập nhật quỹ hoặc thêm nhân viên: nạp lại số liệu mới từ máy chủ
  const sig = period.entries.map((e) => `${e.employeeId}:${e.workDays}:${e.kpiBp}:${e.note ?? ''}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setRows(init()), [sig]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const ask = useConfirm();
  const row = (id: string) => rows[id] ?? { workDays: '0', kpiPct: '100', note: '' };
  const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
  const bad = (id: string) => {
    const r = row(id);
    const w = num(r.workDays);
    const k = num(r.kpiPct);
    return {
      workDays: !(w >= 0 && w <= 31 && Math.round(w * 2) === w * 2) ? 'Từ 0 đến 31, bước 0,5' : '',
      kpiPct: !(k >= 0 && k <= 200 && Number.isInteger(k)) ? 'Số nguyên 0 đến 200' : '',
    };
  };
  const invalid = period.entries.some((e) => { const b = bad(e.employeeId); return !!(b.workDays || b.kpiPct); });
  const dirty = period.entries.some((e) => { const r = row(e.employeeId); return num(r.workDays) !== Number(e.workDays) || num(r.kpiPct) !== e.kpiBp / 100 || r.note !== (e.note ?? ''); });
  const set = (id: string, k: 'workDays' | 'kpiPct' | 'note', v: string) => setRows((r) => ({ ...r, [id]: { ...row(id), [k]: v } }));
  const numIn = (v: string) => v.replace(',', '.').replace(/[^\d.]/g, '');
  const act = (fn: () => Promise<{ error?: string }>, ok: string) => start(async () => {
    setErr('');
    setMsg('');
    const r = await fn();
    if (r.error) setErr(r.error);
    else setMsg(ok);
  });
  const total = period.entries.reduce((a, e) => a + BigInt(e.amount), 0n);
  const hours = period.basis === 'HOURS';
  const tips = BigInt(period.tipCollected ?? '0') > 0n;

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground">
            <tr><th className="px-3 py-2">Nhân viên</th><th>Bộ phận</th><th>Bậc</th><th className="text-right">Hệ số</th>{hours ? <><th className="text-right">Giờ công</th><th className="text-right">Vắng</th><th className="text-right">Trọng số</th></> : <th className="w-24 text-right">Ngày công</th>}<th className="w-24 text-right">KPI %</th><th className="text-right">Tỷ lệ</th><th className="px-3 text-right">Số tiền SC</th>{tips && <th className="px-3 text-right">Tip</th>}<th className="px-3">Ghi chú</th></tr>
          </thead>
          <tbody>
            {period.entries.map((e) => {
              const r = row(e.employeeId);
              const b = bad(e.employeeId);
              const share = BigInt(period.totalPoints) > 0n ? Number((BigInt(e.points) * 10000n) / BigInt(period.totalPoints)) / 100 : 0;
              return (
                <tr key={e.id} className="border-t border-border">
                  <td className="px-3 py-1.5"><div className="font-medium">{e.employee.fullName}</div><div className="text-xs text-muted-foreground">{e.employee.code} · {e.employee.position}{e.employee.status !== 'ACTIVE' ? ` · ${e.employee.status === 'ON_LEAVE' ? 'nghỉ phép' : 'đã nghỉ việc'}` : ''}</div></td>
                  <td>{e.employee.department}</td>
                  <td>{e.employee.grade.code}</td>
                  <td className="text-right tabular-nums">{(e.coefBp / 10000).toFixed(2)}</td>
                  {hours ? (
                    <>
                      <td className="text-right tabular-nums">{String(Math.round(e.workMinutes / 6) / 10).replace('.', ',')}</td>
                      <td className="text-right tabular-nums">{e.absentDays || ''}</td>
                      <td className="text-right tabular-nums">{(e.deptWeightBp / 10000).toFixed(2).replace('.', ',')}</td>
                    </>
                  ) : <td className="text-right">{canEdit ? <input type="text" inputMode="decimal" aria-label={`Ngày công ${e.employee.fullName}`} aria-invalid={!!b.workDays || undefined} title={b.workDays || undefined} value={r.workDays} onChange={(ev) => set(e.employeeId, 'workDays', numIn(ev.target.value))} onFocus={(ev) => ev.target.select()} className={cn('h-11 w-20 rounded border px-2 text-right', b.workDays ? 'border-destructive' : 'border-border')} /> : Number(e.workDays)}</td>}
                  <td className="text-right">{canEdit ? <input type="text" inputMode="numeric" aria-label={`KPI ${e.employee.fullName}`} aria-invalid={!!b.kpiPct || undefined} title={b.kpiPct || undefined} value={r.kpiPct} onChange={(ev) => set(e.employeeId, 'kpiPct', ev.target.value.replace(/\D/g, ''))} onFocus={(ev) => ev.target.select()} className={cn('h-11 w-20 rounded border px-2 text-right', b.kpiPct ? 'border-destructive' : 'border-border')} /> : e.kpiBp / 100}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{share.toFixed(2)}%</td>
                  <td className="px-3 text-right font-medium tabular-nums">{vnd(e.amount)}</td>
                  {tips && <td className="px-3 text-right tabular-nums">{vnd(e.tipAmount)}{BigInt(e.tipDirect) > 0n && <span className="block text-xs text-muted-foreground">đích danh {vnd(e.tipDirect)}</span>}</td>}
                  <td className="px-3">{canEdit ? <input value={r.note} onChange={(ev) => set(e.employeeId, 'note', ev.target.value)} className="w-full min-w-28 rounded border border-border px-2 py-1 text-xs" /> : e.note}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border font-semibold"><td className="px-3 py-2" colSpan={hours ? 9 : 7}>Tổng {period.entries.length} người</td><td className="px-3 text-right tabular-nums">{vnd(total.toString())} ₫</td>{tips && <td className="px-3 text-right tabular-nums">{vnd(period.tipCollected)} ₫</td>}<td /></tr>
          </tfoot>
        </table>
      </div>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <GuardButton disabled={pending} missing={[!!invalid]} blocked={(!dirty && 'Chưa có thay đổi nào để lưu.')} className={primary} onClick={() => act(() => saveEntries(period.id, period.entries.map((e) => { const r = row(e.employeeId); return { employeeId: e.employeeId, workDays: Number(r.workDays), kpiPct: Number(r.kpiPct), note: r.note.trim() || undefined }; })), 'Đã lưu và chia lại')}>Lưu và chia lại</GuardButton>
          <button disabled={pending} className={ghost} onClick={() => act(() => recompute(period.id), 'Đã cập nhật quỹ theo số liệu chốt sổ mới nhất')}>Cập nhật quỹ</button>
          <button disabled={pending || dirty} className={cn(ghost, 'ml-auto border-brand text-brand')} onClick={async () => { if (await ask({ action: 'hr.sc_post', subject: `Kỳ chia phí phục vụ ${period.month}`, typeToConfirm: period.month, details: ['Duyệt, ghi sổ và khoá kỳ chia. Sau khi khoá không sửa ngày công, KPI được.'] })) act(() => approve(period.id), 'Đã duyệt và khoá kỳ chia'); }}>Duyệt và khoá</button>
        </div>
      )}
      {canEdit && invalid && <p className="text-sm text-destructive">Có ô ngày công (0 đến 31, bước 0,5) hoặc KPI (0 đến 200) chưa đúng, ô viền đỏ.</p>}
      {canEdit && dirty && !invalid && <p className="text-sm text-muted-foreground">Có thay đổi chưa lưu. Bấm Lưu và chia lại.</p>}
      {msg && <p className="text-sm text-success">{msg}</p>}
      {err && <p className="text-sm text-destructive">{err}</p>}
    </div>
  );
}

/** 14/12: thêm nhân viên theo cơ cấu: khối (văn phòng điều hành / cơ sở), cấp, bộ phận; chức danh bỏ trống = chức danh chuẩn */
export function EmployeeForm({ propertyId, grades, canHq = false, initialUnit = 'PROPERTY' }: { propertyId: string; grades: ScGrade[]; canHq?: boolean; initialUnit?: OrgUnit }) {
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const [unit, setUnit] = useState<OrgUnit>(canHq ? initialUnit : 'PROPERTY');
  const [level, setLevel] = useState<OrgLevel>('STAFF');
  const [dept, setDept] = useState(canHq && initialUnit === 'HQ' ? 'HQ_OPS' : 'FO');
  const pick = (u: OrgUnit, l: OrgLevel) => {
    // Quản lý cơ sở luôn ở Ban quản lý; Ban điều hành luôn ở Ban Tổng giám đốc
    const allowed = deptsOf(u).filter((d) => (u === 'PROPERTY' ? (l === 'MANAGER') === (d.code === 'MGMT') : l !== 'EXECUTIVE' || d.code === 'HQ_BOD'));
    setUnit(u); setLevel(l);
    if (!allowed.some((d) => d.code === dept)) setDept(allowed[0].code);
  };
  const depts = deptsOf(unit).filter((d) => (unit === 'PROPERTY' ? (level === 'MANAGER') === (d.code === 'MGMT') : level !== 'EXECUTIVE' || d.code === 'HQ_BOD'));
  return (
    <form
      className="space-y-2 rounded-lg border border-border p-4 text-sm"
      action={(fd) => start(async () => {
        setErr('');
        const body = { ...Object.fromEntries([...fd.entries()].filter(([, v]) => v !== '')), orgUnit: unit, orgLevel: level, department: dept };
        const r = await createEmployee(propertyId, body);
        if (r.error) setErr(r.error);
      })}
    >
      <div className="font-semibold">Thêm nhân viên</div>
      {canHq && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Khối">
          {([['PROPERTY', 'Khách sạn, cơ sở'], ['HQ', 'Văn phòng điều hành']] as const).map(([u, l]) => (
            <button key={u} type="button" role="radio" aria-checked={unit === u} onClick={() => pick(u, 'STAFF')} className={cn(ui.ghost, unit === u && 'border-primary bg-primary/10 font-medium')}>{l}</button>
          ))}
        </div>
      )}
      {unit === 'HQ' && <p className="text-xs text-muted-foreground">Nhân sự văn phòng điều hành tính lương tại cơ sở này, không chia phí phục vụ, tip. Chỉ nhân sự toàn chuỗi xem được hồ sơ.</p>}
      <input name="code" required placeholder="Mã NV (vd GD-015)" className={input} pattern="[A-Z0-9_\-]{2,20}" />
      <input name="fullName" required minLength={2} placeholder="Họ tên" aria-label="Họ tên" className={input} />
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Cấp vị trí" value={level} onChange={(e) => pick(unit, e.target.value as OrgLevel)} className={input}>
          {LEVELS_BY_UNIT[unit].map((l) => <option key={l} value={l}>{levelLabel(unit, l)}</option>)}
        </select>
        <select aria-label={unit === 'HQ' ? 'Phòng ban' : 'Bộ phận'} value={dept} onChange={(e) => setDept(e.target.value)} className={input} disabled={depts.length === 1}>
          {depts.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
        </select>
      </div>
      <input name="position" minLength={2} placeholder={`Chức danh (bỏ trống = ${standardTitle(unit, level, dept)})`} className={input} />
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Bậc phân phối" name="gradeCode" className={input} defaultValue="B2">
          {grades.map((g) => <option key={g.code} value={g.code}>{g.code} · {g.name} ({(g.coefBp / 10000).toFixed(1)})</option>)}
        </select>
        <DateInput aria-label="Ngày bắt đầu" name="startDate" required className={input} />
      </div>
      <input name="phone" placeholder="Điện thoại (không bắt buộc)" aria-label="Điện thoại (không bắt buộc)" className={input} />
      <button disabled={pending} className={cn(primary, 'w-full')}>Thêm</button>
      {err && <p className="text-destructive">{err}</p>}
    </form>
  );
}

/** 14/12: đổi khối, cấp, bộ phận của nhân viên có sẵn (hồ sơ cũ nhập bộ phận / chức danh tự do) */
export function EmployeeOrgEdit({ id, unit: u0, level: l0, department: d0, position, canHq = false }: { id: string; unit: OrgUnit; level: OrgLevel; department: string; position: string; canHq?: boolean }) {
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<OrgUnit>(u0);
  const [level, setLevel] = useState<OrgLevel>(LEVELS_BY_UNIT[u0].includes(l0) ? l0 : 'STAFF');
  const allowedFor = (u: OrgUnit, l: OrgLevel) => deptsOf(u).filter((d) => (u === 'PROPERTY' ? (l === 'MANAGER') === (d.code === 'MGMT') : l !== 'EXECUTIVE' || d.code === 'HQ_BOD'));
  const [dept, setDept] = useState(allowedFor(unit, level).some((d) => d.code === d0) ? d0 : allowedFor(unit, level)[0].code);
  const [title, setTitle] = useState(position);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const pick = (u: OrgUnit, l: OrgLevel) => {
    const allowed = allowedFor(u, l);
    setUnit(u); setLevel(l); setTitle('');
    if (!allowed.some((d) => d.code === dept)) setDept(allowed[0].code);
  };
  if (!open) return <button type="button" className="text-sm underline-offset-2 hover:underline" onClick={() => setOpen(true)}>Đổi vị trí</button>;
  const depts = allowedFor(unit, level);
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      {canHq && (
        <select aria-label="Khối" value={unit} onChange={(e) => pick(e.target.value as OrgUnit, 'STAFF')} className={input}>
          <option value="PROPERTY">Khách sạn, cơ sở</option>
          <option value="HQ">Văn phòng điều hành</option>
        </select>
      )}
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Cấp vị trí" value={level} onChange={(e) => pick(unit, e.target.value as OrgLevel)} className={input}>
          {LEVELS_BY_UNIT[unit].map((l) => <option key={l} value={l}>{levelLabel(unit, l)}</option>)}
        </select>
        <select aria-label="Bộ phận" value={dept} onChange={(e) => { setDept(e.target.value); setTitle(''); }} className={input} disabled={depts.length === 1}>
          {depts.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
        </select>
      </div>
      <input aria-label="Chức danh" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`Bỏ trống = ${standardTitle(unit, level, dept)}`} className={input} />
      <div className="flex gap-2">
        <button type="button" disabled={pending} className={cn(primary, 'flex-1')} onClick={() => start(async () => {
          setErr('');
          const r = await updateEmployee(id, { orgUnit: unit, orgLevel: level, department: dept, ...(title.trim().length >= 2 ? { position: title.trim() } : {}) });
          if (r.error) setErr(r.error); else setOpen(false);
        })}>Lưu</button>
        <button type="button" className={ghost} onClick={() => setOpen(false)}>Huỷ</button>
      </div>
      {err && <p className="text-destructive">{err}</p>}
    </div>
  );
}

export function EmployeeStatus({ id, status }: { id: string; status: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const ask = useConfirm();
  return (
    <span className="flex items-center gap-1">
      <select aria-label="Trạng thái" disabled={pending} defaultValue={status} className="rounded border border-border px-1 py-0.5 text-xs" onChange={(e) => {
        const v = e.target.value;
        const sel = e.target;
        start(async () => {
          // Phase 66: đình chỉ / nghỉ việc khoá tài khoản, đăng xuất mọi phiên, gỡ lịch ca từ hôm nay
          if (v === 'SUSPENDED' || v === 'TERMINATED') {
            const ok = await ask({ action: 'hr.employee_offboard', details: [v === 'SUSPENDED' ? 'Tài khoản phần mềm bị khoá ngay (mở lại bằng Mở khoá tài khoản khi hết đình chỉ)' : 'Tài khoản phần mềm bị khoá vĩnh viễn', 'Mọi phiên đang mở bị đăng xuất', 'Lịch ca từ hôm nay trở đi bị gỡ, không xếp ca được nữa'], danger: true });
            if (!ok) { sel.value = status; return; }
          }
          const r = await updateEmployee(id, v === 'TERMINATED' ? { status: v, endDate: new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) } : { status: v });
          if (r.error) setErr(r.error);
        });
      }}>
        <option value="ACTIVE">Đang làm</option>
        <option value="ON_LEAVE">Nghỉ phép</option>
        <option value="SUSPENDED">Tạm đình chỉ (khoá tài khoản)</option>
        <option value="TERMINATED">Đã nghỉ việc</option>
      </select>
      {err && <span className="text-xs text-destructive" title={err}>!</span>}
    </span>
  );
}

const TIP_SOURCES = [['FNB', 'Nhà hàng, quầy bar'], ['FOLIO', 'Lễ tân (folio)'], ['SPA', 'Spa'], ['OTHER', 'Khác']] as const;
const TIP_METHODS = [['CARD', 'Thẻ'], ['VIETQR', 'VietQR'], ['BANK_TRANSFER', 'Chuyển khoản']] as const;

/** Phase 138: ghi tip điện tử của khách (thẻ, VietQR, chuyển khoản). Tiền mặt nhân viên nhận tay, không ghi ở đây. */
export function TipForm({ propertyId, employees }: { propertyId: string; employees: { id: string; label: string }[] }) {
  const [source, setSource] = useState('FNB');
  const [method, setMethod] = useState('CARD');
  const [amount, setAmount] = useState('');
  const [ref, setRef] = useState('');
  const [employeeId, setEmployee] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState(false);
  const [pending, start] = useTransition();
  const valid = /^[1-9]\d*$/.test(amount);
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-lg border border-border p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await recordTip(propertyId, { source, method, amount, ref: ref.trim() || undefined, employeeId: employeeId || undefined });
          setErr(r.error ?? '');
          setOk(!r.error);
          if (!r.error) { setAmount(''); setRef(''); setEmployee(''); }
        });
      }}
    >
      <label className="block text-xs">Bộ phận nhận
        <select className={cn(input, 'block w-44')} value={source} onChange={(e) => setSource(e.target.value)}>{TIP_SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
      <label className="block text-xs">Hình thức
        <select className={cn(input, 'block w-36')} value={method} onChange={(e) => setMethod(e.target.value)}>{TIP_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
      <label className="block text-xs">Số tiền<div className="w-36"><MoneyInput value={amount} onValueChange={setAmount} aria-label="Số tiền tip" /></div></label>
      <label className="block text-xs">Số giao dịch, số hoá đơn
        <input className={cn(input, 'block w-40')} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} />
      </label>
      <label className="block text-xs">Khách tip đích danh (bỏ trống = vào quỹ chung)
        <select className={cn(input, 'block w-60')} value={employeeId} onChange={(e) => setEmployee(e.target.value)}>
          <option value="">Quỹ tip chung</option>
          {employees.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      <GuardButton className={primary} disabled={pending} missing={[!valid]}>Ghi tip</GuardButton>
      {ok && <span className="text-xs text-success">Đã ghi: Nợ 1121 / Có 3388</span>}
      {err && <span className="w-full text-xs text-destructive">{err}</span>}
    </form>
  );
}

export function VoidTip({ id, subject }: { id: string; subject: string }) {
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  return (
    <span>
      <button className={ui.small} disabled={pending} onClick={async () => {
        const ok = await ask({ action: 'hr.tip_void', subject, details: ['Ghi bút toán đảo Nợ 3388 / Có 1121', 'Dòng tip đã chia trong kỳ đã duyệt thì không huỷ được'], danger: true });
        if (!ok?.reason) return;
        start(async () => setErr((await voidTip(id, ok.reason!)).error ?? ''));
      }}>Huỷ</button>
      {err && <span className="block text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Trọng số bộ phận (1,00 = bình thường; 0,10 đến 3,00) dùng khi chia theo giờ công */
export function WeightsForm({ propertyId, rows }: { propertyId: string; rows: { department: string; weightBp: number; configured: boolean }[] }) {
  const init = () => Object.fromEntries(rows.map((r) => [r.department, String(r.weightBp / 10000).replace('.', ',')]));
  const [vals, setVals] = useState<Record<string, string>>(init);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState(false);
  const [pending, start] = useTransition();
  const bp = (v: string) => Math.round(Number(v.replace(',', '.')) * 10000);
  const bad = (v: string) => !(bp(v) >= 1000 && bp(v) <= 30000);
  const invalid = rows.some((r) => bad(vals[r.department] ?? ''));
  if (!rows.length) return <p className={ui.empty}>Chưa có nhân viên nào nên chưa có bộ phận.</p>;
  return (
    <div className="space-y-2 text-sm">
      <div className="overflow-x-auto"><table className="text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 pr-6">Bộ phận</th><th className="text-right">Trọng số</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.department} className="border-t border-border">
              <td className="py-1 pr-6">{r.department}{!r.configured && <span className="block text-xs text-muted-foreground">mặc định</span>}</td>
              <td className="text-right"><input inputMode="decimal" aria-label={`Trọng số ${r.department}`} aria-invalid={bad(vals[r.department] ?? '') || undefined} value={vals[r.department] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [r.department]: e.target.value.replace(/[^\d,.]/g, '') }))} className={cn(input, 'w-20 text-right', bad(vals[r.department] ?? '') && 'border-destructive')} /></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <GuardButton className={primary} disabled={pending} missing={[!!invalid]} onClick={() => start(async () => {
        const r = await saveWeights(propertyId, rows.map((x) => ({ department: x.department, weightBp: bp(vals[x.department]) })));
        setErr(r.error ?? '');
        setOk(!r.error);
      })}>Lưu trọng số</GuardButton>
      {invalid && <p className="text-xs text-destructive">Trọng số từ 0,1 đến 3.</p>}
      {ok && <span className="ml-2 text-xs text-success">Đã lưu. Kỳ chia nháp theo giờ công tính lại khi bấm Cập nhật quỹ.</span>}
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  );
}
