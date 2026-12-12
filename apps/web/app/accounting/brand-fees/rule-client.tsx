'use client';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { saveRule } from './actions';

export type Rule = { propertyId: string; royaltyBp: number; marketingBp: number; marketingPerKey: string; techPerKey: string; mgmtBp: number; effectiveFrom: string; isActive: boolean; note: string | null };

/** Phase 78: sửa quy tắc phí của một cơ sở (phần trăm nhập theo %, lưu theo phần vạn) */
export function RuleForm({ pid, rule, today }: { pid: string; rule: Rule | null; today: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    royalty: rule ? String(rule.royaltyBp / 100) : '0', marketing: rule ? String(rule.marketingBp / 100) : '0', mgmt: rule ? String(rule.mgmtBp / 100) : '0',
    marketingPerKey: rule?.marketingPerKey ?? '0', techPerKey: rule?.techPerKey ?? '0', effectiveFrom: rule?.effectiveFrom.slice(0, 10) ?? today, isActive: rule?.isActive ?? true, note: rule?.note ?? '',
  });
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  if (!open) return <button className={ui.small} onClick={() => setOpen(true)}>{rule ? 'Sửa' : 'Đặt quy tắc'}</button>;
  const bp = (v: string) => Math.round(Number(v.replace(',', '.') || 0) * 100);
  const num = (v: string) => v.replace(/[^\d.,]/g, '');
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-md bg-muted p-2 text-xs">
      <label>Phí thương hiệu (% DT phòng)<input className={cn(ui.input, 'w-20')} value={f.royalty} onChange={(e) => setF({ ...f, royalty: num(e.target.value) })} /></label>
      <label>Quỹ tiếp thị (% DT phòng)<input className={cn(ui.input, 'w-20')} value={f.marketing} onChange={(e) => setF({ ...f, marketing: num(e.target.value) })} /></label>
      <label>Quỹ tiếp thị / phòng / tháng<input className={cn(ui.input, 'w-28')} value={f.marketingPerKey} onChange={(e) => setF({ ...f, marketingPerKey: e.target.value.replace(/\D/g, '') })} /></label>
      <label>Công nghệ / phòng / tháng<input className={cn(ui.input, 'w-28')} value={f.techPerKey} onChange={(e) => setF({ ...f, techPerKey: e.target.value.replace(/\D/g, '') })} /></label>
      <label>Phí quản lý (% tổng DT)<input className={cn(ui.input, 'w-20')} value={f.mgmt} onChange={(e) => setF({ ...f, mgmt: num(e.target.value) })} /></label>
      <label>Hiệu lực từ<DateInput className={ui.input} value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Đang áp dụng</label>
      <label className="min-w-48 flex-1">Ghi chú<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <button className={ui.primary} disabled={busy} onClick={() => start(async () => {
        const r = await saveRule(pid, { royaltyBp: bp(f.royalty), marketingBp: bp(f.marketing), mgmtBp: bp(f.mgmt), marketingPerKey: f.marketingPerKey || '0', techPerKey: f.techPerKey || '0', effectiveFrom: f.effectiveFrom, isActive: f.isActive, note: f.note || undefined });
        setErr(r.error ?? '');
        if (!r.error) setOpen(false);
      })}>Lưu</button>
      <button className={ui.ghost} onClick={() => setOpen(false)}>Đóng</button>
      {err && <p role="alert" className="w-full text-destructive">{err}</p>}
    </div>
  );
}
