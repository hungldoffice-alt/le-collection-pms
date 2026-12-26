'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { fmtDate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addReadinessItem, markReadinessDone, markReadinessNa, removeHiringPlan, saveHiringPlan, saveRampStages, signReadiness } from './actions';
import type { RampStageRow } from './types';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}

/** Phase 162: quản lý đánh dấu xong kèm ghi chú bằng chứng (số giấy phép, biên bản, người kiểm tra) */
export function ReadinessDone({ pid, id, label }: { pid: string; id: string; label: string }) {
  const { busy, go, node } = useRun();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>Đánh dấu xong</button>;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(ui.input, 'w-72')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Bằng chứng: số giấy, ngày kiểm tra, người kiểm tra" aria-label={`Bằng chứng ${label}`} />
        <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => go(() => markReadinessDone(pid, id, note.trim()), 'Đã đánh dấu xong: chờ quản trị ký', () => setOpen(false))}>Lưu</GuardButton>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {node}
    </div>
  );
}

/** Phase 162: quản trị toàn chuỗi ký (bằng chứng tự kiểm phải còn đạt lúc ký) */
export function ReadinessSign({ pid, id, label, evidence }: { pid: string; id: string; label: string; evidence: string | null }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col gap-1">
      <button className={ui.small} disabled={busy} onClick={async () => {
        if (!(await ask({ action: 'prop.readiness_sign', subject: label, details: [evidence ? `Bằng chứng tự kiểm: ${evidence}` : 'Hạng mục không có bằng chứng tự kiểm, dựa vào ghi chú của quản lý', 'Ký xong không sửa được; khi mọi hạng mục bắt buộc đã ký, cơ sở mới chuyển sang hoạt động được.'] }))) return;
        go(() => signReadiness(pid, id), 'Đã ký');
      }}>Ký</button>
      {node}
    </span>
  );
}

/** Hạng mục bắt buộc không áp dụng (cơ sở không có bếp, không bán qua OTA): chỉ quản trị toàn chuỗi, lý do ≥ 10 ký tự */
export function ReadinessNa({ pid, id, label }: { pid: string; id: string; label: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col gap-1">
      <button className={ui.ghost} disabled={busy} onClick={async () => {
        const r = await ask({ action: 'prop.readiness_na', subject: label, details: ['Chỉ dùng khi cơ sở thật sự không có hoạt động này (vd không có bếp, không bán qua OTA).'] });
        if (!r?.reason) return;
        go(() => markReadinessNa(pid, id, r.reason!), 'Đã đánh dấu không áp dụng');
      }}>Không áp dụng</button>
      {node}
    </span>
  );
}

export function ReadinessAdd({ pid, today }: { pid: string; today: string }) {
  const { busy, go, node } = useRun();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [owner, setOwner] = useState('');
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block flex-1">Hạng mục thêm<input className={cn(ui.input, 'mt-1 block w-full')} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Vd: Đào tạo lễ tân quy trình nhận phòng" /></label>
        <label className="block">Hạn<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={due} min={today} onChange={(e) => setDue(e.target.value)} /></div></label>
        <label className="block">Người phụ trách<input className={cn(ui.input, 'mt-1 block w-44')} value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={100} /></label>
        <GuardButton className={ui.small} disabled={busy} missing={[title.trim().length < 3 && 'tiêu đề (ít nhất 3 ký tự)']} onClick={() => go(() => addReadinessItem(pid, { title: title.trim(), dueDate: due || undefined, owner: owner.trim() || undefined }), 'Đã thêm hạng mục', () => { setTitle(''); setDue(''); setOwner(''); })}>Thêm</GuardButton>
      </div>
      {node}
    </div>
  );
}

type StageForm = { fromDate: string; capPct: string; note: string; locked: boolean };
/** Phase 164: giai đoạn mở bán dần; giai đoạn đã bắt đầu (trước ngày kinh doanh) khoá, không sửa */
export function RampEditor({ pid, stages, businessDate }: { pid: string; stages: RampStageRow[]; businessDate: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [rows, setRows] = useState<StageForm[]>(stages.map((s) => ({ fromDate: s.fromDate, capPct: String(s.capPct), note: s.note ?? '', locked: s.fromDate < businessDate })));
  const set = (i: number, k: 'fromDate' | 'capPct' | 'note', v: string) => setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const preset = () => {
    const d = (n: number) => { const t = new Date(`${businessDate}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
    setRows([{ fromDate: d(0), capPct: '30', note: 'Mở mềm', locked: false }, { fromDate: d(14), capPct: '60', note: '', locked: false }, { fromDate: d(28), capPct: '100', note: 'Mở bán toàn bộ', locked: false }]);
  };
  const valid = rows.every((r) => r.fromDate && Number(r.capPct) >= 1 && Number(r.capPct) <= 100);
  return (
    <div className="space-y-2 text-sm">
      <div className="overflow-x-auto max-w-2xl"><table className="w-full [&_td]:px-2 [&_th]:px-2">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Từ đêm</th><th className="text-right">% phòng mở bán</th><th>Ghi chú</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              <td className="py-1"><div className="w-36">{r.locked ? fmtDate(r.fromDate) : <DateInput className={ui.input} value={r.fromDate} min={businessDate} onChange={(e) => set(i, 'fromDate', e.target.value)} aria-label="Từ đêm" />}</div></td>
              <td className="text-right">{r.locked ? `${r.capPct}%` : <input className={cn(ui.input, 'w-20 text-right')} inputMode="numeric" value={r.capPct} onChange={(e) => set(i, 'capPct', e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label="Phần trăm phòng mở bán" />}</td>
              <td>{r.locked ? r.note : <input className={cn(ui.input, 'w-56')} value={r.note} maxLength={200} onChange={(e) => set(i, 'note', e.target.value)} aria-label="Ghi chú" />}</td>
              <td className="text-right">{r.locked ? <span className="text-xs text-muted-foreground">Đã bắt đầu</span> : <button className={ui.ghost} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Bỏ</button>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="flex flex-wrap gap-2">
        <button className={ui.small} onClick={() => setRows((x) => [...x, { fromDate: businessDate, capPct: '100', note: '', locked: false }])}>Thêm giai đoạn</button>
        {!stages.length && <button className={ui.small} onClick={preset}>Gợi ý 30% → 60% → 100%</button>}
        <GuardButton className={ui.primary} disabled={busy} missing={[!valid]} onClick={async () => {
          const list = rows.map((r) => ({ fromDate: r.fromDate, capPct: Number(r.capPct), note: r.note.trim() || undefined }));
          if (!(await ask({ action: 'rm.ramp_save', subject: 'Giai đoạn mở bán dần', details: list.length ? list.map((s) => `Từ ${fmtDate(s.fromDate)}: ${s.capPct}% số phòng`) : ['Xoá mọi giai đoạn chưa bắt đầu: bán không giới hạn theo giai đoạn'] }))) return;
          go(() => saveRampStages(pid, list), 'Đã lưu giai đoạn mở bán');
        }}>Lưu</GuardButton>
      </div>
      {node}
    </div>
  );
}

const DEPTS = [['FO', 'Lễ tân'], ['HK', 'Buồng phòng'], ['FB', 'Nhà hàng'], ['KITCHEN', 'Bếp'], ['SPA', 'Spa'], ['ENG', 'Kỹ thuật'], ['SEC', 'An ninh'], ['LAUNDRY', 'Xưởng giặt'], ['PLANT', 'Xưởng nước'], ['ADMIN', 'Hành chính, kế toán']] as const;

/** Phase 164: kế hoạch tuyển theo bộ phận và mốc cần đủ người (mã bộ phận khớp bộ phận trên hồ sơ nhân viên) */
export function HiringForm({ pid, today, departments }: { pid: string; today: string; departments: string[] }) {
  const { busy, go, node } = useRun();
  const opts = [...new Set([...DEPTS.map((d) => d[0]), ...departments.map((d) => d.toUpperCase())])];
  const label = new Map<string, string>(DEPTS.map((d) => [d[0], d[1]]));
  const [dept, setDept] = useState(opts[0]);
  const [needBy, setNeedBy] = useState('');
  const [n, setN] = useState('');
  const [note, setNote] = useState('');
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">Bộ phận<select className={cn(ui.input, 'mt-1 block w-44')} value={dept} onChange={(e) => setDept(e.target.value)}>{opts.map((d) => <option key={d} value={d}>{label.get(d) ? `${label.get(d)} (${d})` : d}</option>)}</select></label>
        <label className="block">Cần đủ người trước<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={needBy} min={today} onChange={(e) => setNeedBy(e.target.value)} /></div></label>
        <label className="block">Số người<input className={cn(ui.input, 'mt-1 block w-24 text-right')} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
        <label className="block flex-1">Ghi chú<input className={cn(ui.input, 'mt-1 block w-full')} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
        <button className={ui.small} disabled={busy || !needBy || !Number(n)} onClick={() => go(() => saveHiringPlan(pid, { department: dept, needBy, targetHeadcount: Number(n), note: note.trim() || undefined }), 'Đã lưu kế hoạch tuyển', () => { setN(''); setNote(''); })}>Lưu</button>
      </div>
      <p className="text-xs text-muted-foreground">Cùng bộ phận và cùng mốc thì lưu đè số người. Người đã nhận việc được tính theo bộ phận trên hồ sơ nhân viên và ngày vào làm.</p>
      {node}
    </div>
  );
}

export function HiringRemove({ pid, id }: { pid: string; id: string }) {
  const { busy, go, node } = useRun();
  return <span className="inline-flex flex-col gap-1"><button className={ui.ghost} disabled={busy} onClick={() => go(() => removeHiringPlan(pid, id), 'Đã xoá')}>Xoá</button>{node}</span>;
}
