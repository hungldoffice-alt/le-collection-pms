'use client';
import { DateInput } from '@/components/pms/date-input';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ackUtilityAlert, addInterCompany, addLease, addReading } from './actions';

function useForm<T extends Record<string, string>>(init: T) {
  const [v, setV] = useState(init);
  const bind = (k: keyof T) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });
  return { v, bind, reset: () => setV(init) };
}
const clean = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== ''));

function Submit({ label, onRun }: { label: string; onRun: () => Promise<{ error?: string }> }) {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => start(async () => setErr((await onRun()).error))}>{label}</button>
      {err && <span className="text-sm text-destructive">{err}</span>}
    </div>
  );
}

type Step = { months: string; pct: string };
/** Bậc tăng giá: sau N tháng kể từ ngày bắt đầu, tăng X% so với giá đang áp dụng */
export function StepRows({ rows, onChange }: { rows: Step[]; onChange: (r: Step[]) => void }) {
  return (
    <div className="space-y-1 text-xs">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1">
          Sau<input className={cn(ui.input, 'w-20')} inputMode="numeric" value={r.months} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, months: e.target.value } : x)))} aria-label="Sau số tháng" />tháng tăng
          <input className={cn(ui.input, 'w-20')} inputMode="decimal" value={r.pct} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} aria-label="Tăng phần trăm" />%
          <button type="button" className={ui.ghost} onClick={() => onChange(rows.filter((_, j) => j !== i))}>Bỏ</button>
        </div>
      ))}
      <button type="button" className={ui.small} onClick={() => onChange([...rows, { months: String(((rows.length ? Number(rows[rows.length - 1].months) || 0 : 0) + 12)), pct: '5' }])}>Thêm bậc tăng giá</button>
    </div>
  );
}
export const stepsBody = (rows: Step[]) => rows.filter((r) => r.months && r.pct).map((r) => ({ afterMonths: Number(r.months), increaseBp: Math.round(Number(r.pct.replace(',', '.')) * 100) }));

export function LeaseForm({ pid }: { pid: string }) {
  const f = useForm({ lessor: '', contractNo: '', startDate: '', endDate: '', monthlyRent: '', escalationPct: '', escalationEveryMonths: '12', depositAmount: '', depositPaidOn: '', rentFreeUntil: '', revenueSharePct: '', revenueShareThreshold: '' });
  const [steps, setSteps] = useState<Step[]>([]);
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <input className={ui.input} placeholder="Bên cho thuê" aria-label="Bên cho thuê" {...f.bind('lessor')} />
      <input className={ui.input} placeholder="Số hợp đồng" aria-label="Số hợp đồng" {...f.bind('contractNo')} />
      <input className={ui.input} placeholder="Tiền thuê / tháng (VND)" aria-label="Tiền thuê / tháng (VND)" inputMode="numeric" {...f.bind('monthlyRent')} />
      <label className="text-xs">Bắt đầu<DateInput className={ui.input} {...f.bind('startDate')} /></label>
      <label className="text-xs">Hết hạn<DateInput className={ui.input} {...f.bind('endDate')} /></label>
      <label className="text-xs">Miễn tiền thuê đến (nếu có)<DateInput className={ui.input} {...f.bind('rentFreeUntil')} /></label>
      <input className={ui.input} placeholder="Tăng giá đều % (vd 5)" aria-label="Tăng giá đều %" inputMode="decimal" {...f.bind('escalationPct')} disabled={steps.length > 0} title={steps.length ? 'Đã khai bậc tăng giá riêng' : undefined} />
      <input className={ui.input} placeholder="Tăng mỗi bao nhiêu tháng" aria-label="Tăng mỗi bao nhiêu tháng" inputMode="numeric" {...f.bind('escalationEveryMonths')} disabled={steps.length > 0} />
      <div className="sm:row-span-2"><StepRows rows={steps} onChange={setSteps} /></div>
      <input className={ui.input} placeholder="% doanh thu trả thêm (vd 2)" aria-label="% doanh thu trả thêm" inputMode="decimal" {...f.bind('revenueSharePct')} />
      <input className={ui.input} placeholder="Doanh thu tháng miễn tính % (VND)" aria-label="Doanh thu tháng miễn tính % (VND)" inputMode="numeric" {...f.bind('revenueShareThreshold')} />
      <input className={ui.input} placeholder="Tiền cọc (VND)" aria-label="Tiền cọc (VND)" inputMode="numeric" {...f.bind('depositAmount')} />
      <label className="text-xs">Ngày đặt cọc<DateInput className={ui.input} {...f.bind('depositPaidOn')} /></label>
      <Submit label="Thêm hợp đồng thuê" onRun={async () => {
        const { escalationPct, escalationEveryMonths, revenueSharePct, ...rest } = f.v;
        const r = await addLease(pid, {
          ...clean(rest),
          escalationBp: escalationPct && !steps.length ? Math.round(Number(escalationPct) * 100) : 0,
          escalationEveryMonths: Number(escalationEveryMonths || 12),
          ...(steps.length ? { stepSchedule: stepsBody(steps) } : {}),
          ...(revenueSharePct ? { revenueShareBp: Math.round(Number(revenueSharePct.replace(',', '.')) * 100) } : {}),
        });
        if (!r.error) { f.reset(); setSteps([]); }
        return r;
      }} />
    </div>
  );
}

export function ReadingForm({ pid }: { pid: string }) {
  const f = useForm({ meter: 'ELECTRIC', meterCode: '', readingDate: '', reading: '', unitCost: '', tariffWindow: '' });
  const [reset, setReset] = useState(false);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <select aria-label="Loại đồng hồ" className={cn(ui.input, 'w-28')} {...f.bind('meter')}><option value="ELECTRIC">Điện</option><option value="WATER">Nước</option><option value="GAS">Gas</option><option value="FUEL">Dầu (máy phát, lò hơi)</option></select>
      <input className={cn(ui.input, 'w-28')} placeholder="Mã đồng hồ" aria-label="Mã đồng hồ" {...f.bind('meterCode')} />
      {f.v.meter === 'ELECTRIC' && <select className={cn(ui.input, 'w-40')} aria-label="Biểu giá (công tơ 3 giá)" {...f.bind('tariffWindow')}><option value="">Tổng (1 giá)</option><option value="OFF_PEAK">Thấp điểm</option><option value="STANDARD">Bình thường</option><option value="PEAK">Cao điểm</option></select>}
      <DateInput aria-label="Ngày đọc chỉ số" className={cn(ui.input, 'w-40')} {...f.bind('readingDate')} />
      <input className={cn(ui.input, 'w-32')} placeholder="Chỉ số" aria-label="Chỉ số" inputMode="decimal" {...f.bind('reading')} />
      <input className={cn(ui.input, 'w-32')} placeholder="Đơn giá (VND)" aria-label="Đơn giá (VND)" inputMode="numeric" {...f.bind('unitCost')} />
      <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} />Đồng hồ mới</label>
      <Submit label="Ghi chỉ số" onRun={async () => { const r = await addReading(pid, { ...clean({ ...f.v, meterCode: f.v.meterCode.toUpperCase(), tariffWindow: f.v.meter === 'ELECTRIC' ? f.v.tariffWindow : '' }), meterReset: reset || undefined }); if (!r.error) f.reset(); return r; }} />
    </div>
  );
}

export function InterCompanyForm({ props }: { props: { id: string; name: string }[] }) {
  const f = useForm({ fromPropertyId: props[0]?.id ?? '', toPropertyId: props[1]?.id ?? '', postingDate: '', amount: '', description: '', usaliDept: '' });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-xs">Cơ sở cung cấp<select className={ui.input} {...f.bind('fromPropertyId')}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="text-xs">Cơ sở nhận<select className={ui.input} {...f.bind('toPropertyId')}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <DateInput aria-label="Ngày hạch toán" className={cn(ui.input, 'w-40')} {...f.bind('postingDate')} />
      <input className={cn(ui.input, 'w-36')} placeholder="Số tiền (VND)" aria-label="Số tiền (VND)" inputMode="numeric" {...f.bind('amount')} />
      <input className={cn(ui.input, 'w-64')} placeholder="Nội dung, vd Giặt là tháng 12" aria-label="Nội dung" {...f.bind('description')} />
      <Submit label="Ghi phân bổ nội bộ" onRun={async () => { const r = await addInterCompany(clean(f.v)); if (!r.error) f.reset(); return r; }} />
    </div>
  );
}

/** Phase 54: ghi kết quả kiểm tra cảnh báo tiêu thụ bất thường */
export function AckAlert({ id }: { id: string }) {
  const [note, setNote] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input className={cn(ui.input, 'w-64')} placeholder="Kết quả kiểm tra (rò rỉ, hỏng van...)" aria-label="Kết quả kiểm tra (rò rỉ, hỏng van...)" value={note} onChange={(e) => setNote(e.target.value)} />
      <Submit label="Đã kiểm tra" onRun={() => (note.trim().length < 3 ? Promise.resolve({ error: 'Ghi kết quả kiểm tra (ít nhất 3 ký tự)' }) : ackUtilityAlert(id, note.trim()))} />
    </div>
  );
}
