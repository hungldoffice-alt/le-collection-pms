'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { createRateLock, createYieldRule, deleteRateLock, toggleYieldRule } from './actions';

type RT = { id: string; code: string; name: string };

function useRun() {
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, ok: string, done?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.error ?? ok);
    if (!r.error) done?.();
  });
  return { msg, busy, go };
}

/** Thêm quy tắc: công suất trong khoảng [từ, đến) thì cộng / trừ phần trăm vào giá đêm */
export function YieldRuleForm({ pid, types }: { pid: string; types: RT[] }) {
  const { msg, busy, go } = useRun();
  const [f, setF] = useState({ name: '', roomTypeId: '', minOccPct: '80', maxOccPct: '101', adjustPct: '10', withinDays: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = () => go(() => createYieldRule(pid, {
    name: f.name, roomTypeId: f.roomTypeId || null, minOccPct: Number(f.minOccPct), maxOccPct: Number(f.maxOccPct),
    adjustBp: Math.round(Number(f.adjustPct) * 100), withinDays: f.withinDays === '' ? null : Number(f.withinDays),
  }), 'Đã thêm quy tắc', () => setF({ ...f, name: '' }));
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <h3 className="text-sm font-medium">Thêm quy tắc</h3>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <label className="text-xs">Tên<input className={ui.input} value={f.name} onChange={set('name')} placeholder="Công suất cao" /></label>
        <label className="text-xs">Hạng phòng<select className={ui.input} value={f.roomTypeId} onChange={set('roomTypeId')}><option value="">Mọi hạng</option>{types.map((t) => <option key={t.id} value={t.id}>{t.code} {t.name}</option>)}</select></label>
        <label className="text-xs">Công suất từ (%)<input className={ui.input} inputMode="numeric" value={f.minOccPct} onChange={set('minOccPct')} /></label>
        <label className="text-xs">Đến dưới (%)<input className={ui.input} inputMode="numeric" value={f.maxOccPct} onChange={set('maxOccPct')} /></label>
        <label className="text-xs">Điều chỉnh (%)<input className={ui.input} inputMode="decimal" value={f.adjustPct} onChange={set('adjustPct')} /></label>
        <label className="text-xs">Chỉ trong N ngày tới<input className={ui.input} inputMode="numeric" value={f.withinDays} onChange={set('withinDays')} placeholder="mọi ngày" /></label>
      </div>
      <p className="text-xs text-muted-foreground">Số âm là giảm giá: chỉ được đặt cho một hạng phòng đã có giá sàn, giá sau giảm không thấp hơn giá sàn. Đến dưới 101% nghĩa là tới khi kín phòng.</p>
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy} missing={[f.name.trim().length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={submit}>Thêm quy tắc</GuardButton>
        {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

export function ToggleRule({ id, active }: { id: string; active: boolean }) {
  const { msg, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => go(() => toggleYieldRule(id, !active), active ? 'Đã tắt' : 'Đã bật')}>{active ? 'Tắt' : 'Bật'}</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

/** Khoá giá: những ngày này giá công bố giữ nguyên, quy tắc theo công suất không áp dụng */
export function RateLockForm({ pid, types }: { pid: string; types: RT[] }) {
  const { msg, busy, go } = useRun();
  const [f, setF] = useState({ roomTypeId: '', fromDate: '', toDate: '', reason: '' });
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <h3 className="text-sm font-medium">Khoá giá theo ngày</h3>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs">Hạng phòng<select className={ui.input} value={f.roomTypeId} onChange={(e) => setF({ ...f, roomTypeId: e.target.value })}><option value="">Mọi hạng</option>{types.map((t) => <option key={t.id} value={t.id}>{t.code} {t.name}</option>)}</select></label>
        <label className="text-xs">Từ ngày<DateInput value={f.fromDate} onChange={(e) => setF({ ...f, fromDate: e.target.value })} /></label>
        <label className="text-xs">Đến ngày<DateInput value={f.toDate} onChange={(e) => setF({ ...f, toDate: e.target.value })} /></label>
        <label className="text-xs">Lý do<input className={ui.input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Giá hợp đồng đoàn, sự kiện" /></label>
      </div>
      <div className="flex items-center gap-2">
        <GuardButton className={ui.primary} disabled={busy || !f.fromDate || !f.toDate} missing={[f.reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => go(() => createRateLock(pid, { ...f, roomTypeId: f.roomTypeId || null }), 'Đã khoá giá', () => setF({ ...f, reason: '' }))}>Khoá giá</GuardButton>
        {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

export function UnlockButton({ id }: { id: string }) {
  const { msg, busy, go } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => go(() => deleteRateLock(id), 'Đã gỡ')}>Gỡ khoá</button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}
