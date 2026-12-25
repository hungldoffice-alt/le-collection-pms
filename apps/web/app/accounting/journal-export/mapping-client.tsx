'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { deleteMapping, saveMapping } from './actions';
import { DEPTS } from './depts';


export function MappingForm() {
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [f, setF] = useState({ target: 'ALL', accountCode: '', usaliDept: '', exportCode: '', note: '' });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="space-y-2 rounded-xl border bg-card p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-5">
        <label>Phần mềm<select className={cn(ui.input, 'mt-1')} value={f.target} onChange={(e) => set('target', e.target.value)}><option value="ALL">Cả MISA và FAST</option><option value="MISA">MISA</option><option value="FAST">FAST</option></select></label>
        <label>TK trên PMS<input className={cn(ui.input, 'mt-1')} inputMode="numeric" value={f.accountCode} onChange={(e) => set('accountCode', e.target.value.replace(/\D/g, ''))} placeholder="5113" /></label>
        <label>Bộ phận<select className={cn(ui.input, 'mt-1')} value={f.usaliDept} onChange={(e) => set('usaliDept', e.target.value)}>{DEPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>TK bên phần mềm<input className={cn(ui.input, 'mt-1')} value={f.exportCode} onChange={(e) => set('exportCode', e.target.value.trim())} placeholder="51131" /></label>
        <label>Ghi chú<input className={cn(ui.input, 'mt-1')} value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
      </div>
      <GuardButton className={ui.primary} disabled={busy} missing={[f.accountCode.length < 3 && 'mã tài khoản (ít nhất 3 ký tự)', f.exportCode.length < 2 && 'mã xuất (ít nhất 2 ký tự)']} onClick={() => start(async () => { setErr(''); setOk(''); const r = await saveMapping(f); if (r.error) setErr(r.error); else { setOk(`Đã lưu: ${f.accountCode}${f.usaliDept ? ` (${f.usaliDept})` : ''} → ${f.exportCode}`); set('exportCode', ''); } })}>Lưu ánh xạ</GuardButton>
      {err && <p role="alert" className="text-destructive">{err}</p>}
      {ok && <p className="text-success">{ok}</p>}
    </div>
  );
}

export function DeleteMapping({ id }: { id: string }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState('');
  return (
    <span>
      <button className="text-xs text-muted-foreground underline underline-offset-4 hover:text-destructive" disabled={busy} onClick={() => start(async () => { const r = await deleteMapping(id); if (r.error) setErr(r.error); })}>Bỏ</button>
      {err && <span role="alert" className="ml-1 text-xs text-destructive">{err}</span>}
    </span>
  );
}
