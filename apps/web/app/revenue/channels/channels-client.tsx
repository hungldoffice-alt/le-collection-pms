'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createRule, deactivateRule, markApplied, scanChannels, setCommission } from './actions';

/** Hoa hồng của một kênh OTA / đại lý (%), lưu theo phần vạn */
export function CommissionInput({ pid, name, value }: { pid: string; name: string; value: number | null }) {
  const [v, setV] = useState(value === null ? '' : String(value / 100));
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const pct = v.trim() === '' ? null : Number(v.replace(',', '.'));
    if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 50)) return setMsg('0–50%');
    const r = await setCommission(pid, name, pct === null ? null : Math.round(pct * 100));
    setMsg(r.error ?? 'Đã lưu');
  });
  return (
    <span className="inline-flex items-center gap-1">
      <input aria-label={`Hoa hồng ${name}`} inputMode="decimal" className={cn(ui.input, 'w-20 text-right')} value={v} onChange={(e) => setV(e.target.value)} />
      <span className="text-xs text-muted-foreground">%</span>
      <button className={ui.small} disabled={pending} onClick={save}>Lưu</button>
      {msg && <span className={cn('text-xs', msg === 'Đã lưu' ? 'text-success' : 'text-destructive')}>{msg}</span>}
    </span>
  );
}

/** Thêm quy tắc: công suất đêm từ X% thì đóng (hoặc chỉ nhận từ N đêm) các kênh hoa hồng từ Y% */
export function RuleForm({ pid }: { pid: string }) {
  const [f, setF] = useState({ occupancyPct: '82', commissionPct: '15', action: 'CLOSE' as 'CLOSE' | 'MIN_STAY', minStay: '2', horizonDays: '90', note: '' });
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await createRule(pid, { occupancyPct: +f.occupancyPct, minCommissionBp: Math.round(Number(f.commissionPct.replace(',', '.')) * 100), action: f.action, ...(f.action === 'MIN_STAY' ? { minStay: +f.minStay } : {}), horizonDays: +f.horizonDays, note: f.note.trim() || undefined });
    setMsg(r.error ?? 'Đã thêm quy tắc và quét lại lịch đóng kênh');
  });
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        <label className="block text-xs text-muted-foreground">Công suất từ (%)<input className={ui.input} inputMode="numeric" value={f.occupancyPct} onChange={(e) => setF({ ...f, occupancyPct: e.target.value.replace(/\D/g, '') })} /></label>
        <label className="block text-xs text-muted-foreground">Kênh hoa hồng từ (%)<input className={ui.input} inputMode="decimal" value={f.commissionPct} onChange={(e) => setF({ ...f, commissionPct: e.target.value })} /></label>
        <label className="block text-xs text-muted-foreground">Cách hạn chế
          <select className={ui.input} value={f.action} onChange={(e) => setF({ ...f, action: e.target.value as 'CLOSE' | 'MIN_STAY' })}><option value="CLOSE">Đóng kênh</option><option value="MIN_STAY">Chỉ nhận từ N đêm</option></select>
        </label>
        {f.action === 'MIN_STAY' && <label className="block text-xs text-muted-foreground">Số đêm tối thiểu<input className={ui.input} inputMode="numeric" value={f.minStay} onChange={(e) => setF({ ...f, minStay: e.target.value.replace(/\D/g, '') })} /></label>}
        <label className="block text-xs text-muted-foreground">Xét trước (ngày)<input className={ui.input} inputMode="numeric" value={f.horizonDays} onChange={(e) => setF({ ...f, horizonDays: e.target.value.replace(/\D/g, '') })} /></label>
        <label className="block text-xs text-muted-foreground sm:col-span-2">Ghi chú<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <button className={ui.primary} disabled={pending} onClick={save}>Thêm quy tắc</button>
      {msg && <p className="text-sm text-muted-foreground" role="status">{msg}</p>}
    </div>
  );
}

export function RuleOff({ pid, id, summary }: { pid: string; id: string; summary: string }) {
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const go = async () => {
    if (!(await ask({ action: 'rm.throttle_rule_off', subject: summary }))) return;
    start(async () => setErr((await deactivateRule(pid, id)).error ?? ''));
  };
  return <span>{err && <span className="mr-2 text-xs text-destructive">{err}</span>}<button className={ui.small} disabled={pending} onClick={go}>Ngừng</button></span>;
}

export function ScanButton({ pid }: { pid: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={ui.small} disabled={pending} onClick={() => start(async () => {
        const r = await scanChannels(pid);
        const d = r.data as { opened: unknown[]; lifted: unknown[] } | undefined;
        setMsg(r.error ?? `Đóng mới ${d?.opened.length ?? 0}, mở lại ${d?.lifted.length ?? 0}`);
      })}>Quét lại ngay</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

/** Đánh dấu đã đóng / đã mở lại trên kênh (OneCMS / trang đối tác) cho các dòng được chọn */
export function ApplyList({ pid, kind, rows }: { pid: string; kind: 'CLOSE' | 'LIFT'; rows: { id: string; label: string }[] }) {
  const [sel, setSel] = useState<string[]>(rows.map((r) => r.id));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState('');
  if (!rows.length) return <p className="text-sm text-muted-foreground">{kind === 'CLOSE' ? 'Không có kênh nào cần đóng thêm.' : 'Không có kênh nào cần mở lại.'}</p>;
  return (
    <div className="space-y-2">
      <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
        {rows.map((r) => (
          <li key={r.id}><label className="flex items-center gap-2"><input type="checkbox" checked={sel.includes(r.id)} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} />{r.label}</label></li>
        ))}
      </ul>
      <GuardButton className={ui.primary} disabled={pending} blocked={(!sel.length && 'Chưa chọn mục nào.')} onClick={() => start(async () => setMsg((await markApplied(pid, sel, kind)).error ?? 'Đã ghi'))}>
        {kind === 'CLOSE' ? `Đã đóng trên kênh (${sel.length})` : `Đã mở lại trên kênh (${sel.length})`}
      </GuardButton>
      {msg && <p className="text-xs text-muted-foreground" role="status">{msg}</p>}
    </div>
  );
}
