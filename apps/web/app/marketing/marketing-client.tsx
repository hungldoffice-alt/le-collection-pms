'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addSpend, createCampaign, patchCampaign } from './actions';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <span role="alert" className="text-xs text-destructive">{msg.err}</span> : msg.ok ? <span className="text-xs text-success">{msg.ok}</span> : null;
  return { busy, go, node };
}

export function NewCampaign({ props, chain }: { props: { id: string; name: string }[]; chain: boolean }) {
  const { busy, go, node } = useRun();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [pid, setPid] = useState(chain ? '' : props[0]?.id ?? '');
  const [channel, setChannel] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-4 text-sm">
      <label>Mã (utm_campaign)<input className={cn(ui.input, 'mt-1 w-40 font-mono')} value={code} onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ''))} placeholder="tet-2027" /></label>
      <label>Tên chiến dịch<input className={cn(ui.input, 'mt-1 w-56')} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Phạm vi<select className={cn(ui.input, 'mt-1')} value={pid} onChange={(e) => setPid(e.target.value)}>{chain && <option value="">Cả chuỗi</option>}{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Kênh quảng cáo<input className={cn(ui.input, 'mt-1 w-32')} value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="facebook" /></label>
      <label className="w-36">Từ ngày<DateInput className={cn(ui.input, 'mt-1')} value={start} onChange={(e) => setStart(e.target.value)} /></label>
      <label className="w-36">Đến ngày<DateInput className={cn(ui.input, 'mt-1')} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      <GuardButton className={ui.primary} disabled={busy} missing={[code.length < 2 && 'mã (ít nhất 2 ký tự)', name.trim().length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => go(() => createCampaign({ code, name, ...(pid ? { propertyId: pid } : {}), channel: channel || undefined, startDate: start || undefined, endDate: end || undefined }), 'Đã tạo', () => { setCode(''); setName(''); })}>Tạo chiến dịch</GuardButton>
      {node}
    </div>
  );
}

export function SpendForm({ id, today, active }: { id: string; today: string; active: boolean }) {
  const { busy, go, node } = useRun();
  const [d, setD] = useState(today);
  const [amt, setAmt] = useState('');
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <DateInput className={cn(ui.input, 'w-36')} value={d} onChange={(e) => setD(e.target.value)} aria-label="Ngày chi" />
      <input className={cn(ui.input, 'w-32')} inputMode="numeric" placeholder="Chi phí ₫" value={amt} onChange={(e) => setAmt(e.target.value.replace(/\D/g, ''))} aria-label="Chi phí quảng cáo" />
      <GuardButton className={ui.small} disabled={busy || !d} missing={[!amt && 'số tiền']} onClick={() => go(() => addSpend(id, { spendDate: d, amount: amt }), 'Đã ghi', () => setAmt(''))}>Ghi chi phí</GuardButton>
      <button className={cn(ui.small, 'text-muted-foreground')} disabled={busy} onClick={() => go(() => patchCampaign(id, { isActive: !active }), active ? 'Đã tạm dừng' : 'Đã bật lại')}>{active ? 'Tạm dừng' : 'Bật lại'}</button>
      {node}
    </span>
  );
}
