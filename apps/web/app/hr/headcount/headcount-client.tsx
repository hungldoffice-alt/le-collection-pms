'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ackHr, scanHr, setHeadcount } from './actions';
import { GuardButton } from '@/components/pms/guard-button';

function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string; data?: unknown }>, ok: (d: unknown) => string) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok: ok(r.data) }); });
  return { msg, busy, go };
}
const Msg = ({ m }: { m: { ok?: string; err?: string } }) => (m.err ? <span className="text-xs text-destructive">{m.err}</span> : m.ok ? <span className="text-xs text-success">{m.ok}</span> : null);

export function BudgetCell({ pid, department, approved }: { pid: string; department: string; approved: number | null }) {
  const [v, setV] = useState(approved === null ? '' : String(approved));
  const { msg, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-1">
      <input aria-label={`Định biên duyệt ${department}`} className={cn(ui.input, 'w-20')} inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} />
      <GuardButton className={ui.small} disabled={busy} missing={[v === '' && 'định biên']} blocked={v !== '' && Number(v) === approved && 'Chưa có thay đổi để lưu.'} onClick={() => go(() => setHeadcount(pid, department, Number(v)), () => 'Đã lưu')}>Lưu</GuardButton>
      <Msg m={msg} />
    </span>
  );
}

export function NewBudget({ pid }: { pid: string }) {
  const [d, setD] = useState('');
  const [n, setN] = useState('');
  const { msg, busy, go } = useRun();
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className="text-xs">Bộ phận (FO, HK, FB…)<input className={cn(ui.input, 'w-32')} value={d} onChange={(e) => setD(e.target.value.toUpperCase())} /></label>
      <label className="text-xs">Định biên<input className={cn(ui.input, 'w-24')} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ''))} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[d.length < 2 && 'tên bộ phận', n === '' && 'định biên']} onClick={() => go(() => setHeadcount(pid, d, Number(n)), () => 'Đã lưu')}>Thêm</GuardButton>
      <Msg m={msg} />
    </div>
  );
}

export function ScanButton({ pid }: { pid: string }) {
  const { msg, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => go(() => scanHr(pid), (d) => `${(d as { created: number }).created} cảnh báo mới`)}>Kiểm tra ngay</button>
      <Msg m={msg} />
    </span>
  );
}

export function AckHr({ pid, id }: { pid: string; id: string }) {
  const { msg, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => go(() => ackHr(pid, id), () => 'Đã xử lý')}>Đã xử lý</button>
      <Msg m={msg} />
    </span>
  );
}
