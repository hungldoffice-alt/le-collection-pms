'use client';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { useEffect, useState, useTransition } from 'react';
import { vnd, type ScGrade, type ScPeriod } from '@/lib/api';
import { cn } from '@/lib/utils';
import { approve, createEmployee, createPeriod, recompute, saveEntries, updateEmployee } from './actions';
import { ui } from '@/lib/ui';

const input = ui.input;
const primary = ui.primary;
const ghost = ui.ghost;

export function NewPeriod({ propertyId, defaultMonth }: { propertyId: string; defaultMonth: string }) {
  const [month, setMonth] = useState(defaultMonth);
  const [retain, setRetain] = useState('0');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="font-medium">Tạo kỳ chia</div>
      <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={input} />
      <label className="flex items-center gap-2">Giữ lại <input type="text" inputMode="decimal" value={retain} onChange={(e) => setRetain(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} className={cn(input, 'w-20 text-right')} />%</label>
      <button disabled={pending || !month || !(Number(retain) >= 0 && Number(retain) <= 100)} className={cn(primary, 'w-full')} onClick={() => start(async () => {
        const r = await createPeriod(propertyId, month, Number(retain) || 0);
        if (r?.error) setErr(r.error);
      })}>Tạo và tính quỹ</button>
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

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground">
            <tr><th className="px-3 py-2">Nhân viên</th><th>Bộ phận</th><th>Bậc</th><th className="text-right">Hệ số</th><th className="w-24 text-right">Ngày công</th><th className="w-24 text-right">KPI %</th><th className="text-right">Tỷ lệ</th><th className="px-3 text-right">Số tiền</th><th className="px-3">Ghi chú</th></tr>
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
                  <td className="text-right">{canEdit ? <input type="text" inputMode="decimal" aria-label={`Ngày công ${e.employee.fullName}`} aria-invalid={!!b.workDays || undefined} title={b.workDays || undefined} value={r.workDays} onChange={(ev) => set(e.employeeId, 'workDays', numIn(ev.target.value))} onFocus={(ev) => ev.target.select()} className={cn('h-11 w-20 rounded border px-2 text-right', b.workDays ? 'border-destructive' : 'border-border')} /> : Number(e.workDays)}</td>
                  <td className="text-right">{canEdit ? <input type="text" inputMode="numeric" aria-label={`KPI ${e.employee.fullName}`} aria-invalid={!!b.kpiPct || undefined} title={b.kpiPct || undefined} value={r.kpiPct} onChange={(ev) => set(e.employeeId, 'kpiPct', ev.target.value.replace(/\D/g, ''))} onFocus={(ev) => ev.target.select()} className={cn('h-11 w-20 rounded border px-2 text-right', b.kpiPct ? 'border-destructive' : 'border-border')} /> : e.kpiBp / 100}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{share.toFixed(2)}%</td>
                  <td className="px-3 text-right font-medium tabular-nums">{vnd(e.amount)}</td>
                  <td className="px-3">{canEdit ? <input value={r.note} onChange={(ev) => set(e.employeeId, 'note', ev.target.value)} className="w-full min-w-28 rounded border border-border px-2 py-1 text-xs" /> : e.note}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border font-semibold"><td className="px-3 py-2" colSpan={7}>Tổng {period.entries.length} người</td><td className="px-3 text-right tabular-nums">{vnd(total.toString())} ₫</td><td /></tr>
          </tfoot>
        </table>
      </div>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button disabled={pending || !dirty || invalid} className={primary} onClick={() => act(() => saveEntries(period.id, period.entries.map((e) => { const r = row(e.employeeId); return { employeeId: e.employeeId, workDays: Number(r.workDays), kpiPct: Number(r.kpiPct), note: r.note.trim() || undefined }; })), 'Đã lưu và chia lại')}>Lưu và chia lại</button>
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

export function EmployeeForm({ propertyId, grades }: { propertyId: string; grades: ScGrade[] }) {
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-2 rounded-lg border border-border p-4 text-sm"
      action={(fd) => start(async () => {
        setErr('');
        const body = Object.fromEntries([...fd.entries()].filter(([, v]) => v !== ''));
        const r = await createEmployee(propertyId, body);
        if (r.error) setErr(r.error);
      })}
    >
      <div className="font-semibold">Thêm nhân viên</div>
      <input name="code" required placeholder="Mã NV (vd GD-015)" className={input} pattern="[A-Z0-9_\-]{2,20}" />
      <input name="fullName" required minLength={2} placeholder="Họ tên" className={input} />
      <div className="grid grid-cols-2 gap-2">
        <select name="department" className={input} defaultValue="FO">
          {[['FO', 'Lễ tân'], ['HK', 'Buồng phòng'], ['FB', 'Nhà hàng, bar'], ['KITCHEN', 'Bếp'], ['SPA', 'Spa'], ['ENG', 'Kỹ thuật'], ['SEC', 'Bảo vệ'], ['ADMIN', 'Văn phòng']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input name="position" required minLength={2} placeholder="Chức danh" className={input} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <select name="gradeCode" className={input} defaultValue="B2">
          {grades.map((g) => <option key={g.code} value={g.code}>{g.code} · {g.name} ({(g.coefBp / 10000).toFixed(1)})</option>)}
        </select>
        <DateInput name="startDate" required className={input} />
      </div>
      <input name="phone" placeholder="Điện thoại (không bắt buộc)" className={input} />
      <button disabled={pending} className={cn(primary, 'w-full')}>Thêm</button>
      {err && <p className="text-destructive">{err}</p>}
    </form>
  );
}

export function EmployeeStatus({ id, status }: { id: string; status: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const ask = useConfirm();
  return (
    <span className="flex items-center gap-1">
      <select disabled={pending} defaultValue={status} className="rounded border border-border px-1 py-0.5 text-xs" onChange={(e) => {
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
