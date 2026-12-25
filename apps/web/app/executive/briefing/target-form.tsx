'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { NumInput } from '@/components/ui/num-input';
import { ui } from '@/lib/ui';
import { setRevenueTarget } from './actions';

/** Phase 99: chỉ tiêu doanh thu tháng (thuần, trước phí phục vụ và VAT) của cơ sở */
export function TargetForm({ properties, month }: { properties: { id: string; name: string }[]; month: string }) {
  const [pid, setPid] = useState(properties[0]?.id ?? '');
  const [m, setM] = useState(month);
  const [amount, setAmount] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <select aria-label="Cơ sở" value={pid} onChange={(e) => setPid(e.target.value)} className="rounded-md border border-border bg-background px-2 py-1.5">{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <input value={m} onChange={(e) => setM(e.target.value)} placeholder="YYYY-MM" className="w-24 rounded-md border border-border px-2 py-1.5" aria-label="Tháng" />
      <NumInput aria-label="Chỉ tiêu tháng (đồng)" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="Chỉ tiêu tháng (đồng)" className="w-48 rounded-md border border-border px-2 py-1.5" />
      <GuardButton className={ui.ghost} disabled={pending || !pid || !/^\d{4}-\d{2}$/.test(m)} missing={[!amount && 'số tiền']} onClick={() => start(async () => { const r = await setRevenueTarget(pid, m, amount); setMsg(r.error ?? 'Đã lưu chỉ tiêu'); })}>Lưu chỉ tiêu</GuardButton>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
