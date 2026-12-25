'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { RISK_DOMAIN_LABEL, RISK_DOMAINS, RISK_ENTRY_STATUS_LABEL, RISK_ENTRY_STATUSES, riskLevel, riskScore, RISK_LEVEL_LABEL, type RiskDomain, type RiskEntryStatus } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { createRisk, reviewRisk } from './actions';
import type { RiskEntry } from './types';

type Res = { error?: string };
function useRun() {
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<Res>, ok: string, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ? { err: r.error } : { ok }); if (!r.error) after?.(); });
  const node = msg.err ? <p role="alert" className="text-sm text-destructive">{msg.err}</p> : msg.ok ? <p className="text-sm text-success">{msg.ok}</p> : null;
  return { busy, go, node };
}
const SCALE = [1, 2, 3, 4, 5];
const LIKELIHOOD_HINT = ['Hiếm', 'Ít khi', 'Có thể', 'Thường', 'Gần như chắc'];
const IMPACT_HINT = ['Rất nhỏ', 'Nhỏ', 'Vừa', 'Lớn', 'Nghiêm trọng'];

function ScoreSelects({ l, i, setL, setI }: { l: number; i: number; setL: (n: number) => void; setI: (n: number) => void }) {
  return (
    <>
      <label className="block">Khả năng<select className={cn(ui.input, 'mt-1 block w-36')} value={l} onChange={(e) => setL(Number(e.target.value))}>{SCALE.map((n) => <option key={n} value={n}>{n}, {LIKELIHOOD_HINT[n - 1]}</option>)}</select></label>
      <label className="block">Ảnh hưởng<select className={cn(ui.input, 'mt-1 block w-36')} value={i} onChange={(e) => setI(Number(e.target.value))}>{SCALE.map((n) => <option key={n} value={n}>{n}, {IMPACT_HINT[n - 1]}</option>)}</select></label>
      <span className="pb-2 text-xs text-muted-foreground">Điểm {riskScore(l, i)}, mức {RISK_LEVEL_LABEL[riskLevel(riskScore(l, i))].toLowerCase()}</span>
    </>
  );
}

/** Phase 160: ghi rủi ro nhập tay (người chịu trách nhiệm, biện pháp, hạn rà soát) */
export function RiskForm({ properties, chainEditable, today }: { properties: { id: string; name: string }[]; chainEditable: boolean; today: string }) {
  const { busy, go, node } = useRun();
  const [title, setTitle] = useState('');
  const [domain, setDomain] = useState<RiskDomain>('OPERATIONAL_QA');
  const [pid, setPid] = useState(properties[0]?.id ?? '');
  const [l, setL] = useState(3);
  const [i, setI] = useState(3);
  const [owner, setOwner] = useState('');
  const [mitigation, setMitigation] = useState('');
  const [due, setDue] = useState('');
  const ready = title.trim().length >= 5 && owner.trim().length >= 2 && mitigation.trim().length >= 10 && !!due && (pid !== '' || chainEditable);
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block flex-1">Rủi ro<input className={cn(ui.input, 'mt-1 block w-full min-w-[16rem]')} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Mất điện kéo dài khi mùa mưa bão" /></label>
        <label className="block">Nhóm<select className={cn(ui.input, 'mt-1 block w-52')} value={domain} onChange={(e) => setDomain(e.target.value as RiskDomain)}>{RISK_DOMAINS.map((d) => <option key={d} value={d}>{RISK_DOMAIN_LABEL[d]}</option>)}</select></label>
        <label className="block">Phạm vi<select className={cn(ui.input, 'mt-1 block w-44')} value={pid} onChange={(e) => setPid(e.target.value)}>{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}{chainEditable && <option value="">Toàn chuỗi</option>}</select></label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <ScoreSelects l={l} i={i} setL={setL} setI={setI} />
        <label className="block">Người chịu trách nhiệm<input className={cn(ui.input, 'mt-1 block w-48')} value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={100} /></label>
        <label className="block">Hạn rà soát<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={due} min={today} onChange={(e) => setDue(e.target.value)} /></div></label>
      </div>
      <textarea className={cn(ui.input, 'h-auto min-h-16 w-full py-2')} value={mitigation} onChange={(e) => setMitigation(e.target.value)} maxLength={2000} placeholder="Biện pháp giảm thiểu (ít nhất 10 ký tự)" aria-label="Biện pháp giảm thiểu (ít nhất 10 ký tự)" />
      <GuardButton className={ui.primary} disabled={busy} missing={[!ready]} onClick={() => go(() => createRisk({ title: title.trim(), domain, propertyId: pid || undefined, likelihood: l, impact: i, owner: owner.trim(), mitigation: mitigation.trim(), reviewDue: due }), 'Đã ghi vào sổ rủi ro', () => { setTitle(''); setOwner(''); setMitigation(''); setDue(''); })}>Ghi rủi ro</GuardButton>
      {node}
    </div>
  );
}

/** Rà soát: chấm lại khả năng / ảnh hưởng, đổi trạng thái, ghi chú (lịch sử chỉ thêm) */
export function RiskReview({ e, today }: { e: RiskEntry; today: string }) {
  const { busy, go, node } = useRun();
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [l, setL] = useState(e.likelihood);
  const [i, setI] = useState(e.impact);
  const [status, setStatus] = useState<RiskEntryStatus>(e.status as RiskEntryStatus);
  const [note, setNote] = useState('');
  const [due, setDue] = useState('');
  if (!open) return <button className={cn(ui.small, 'h-7 text-xs')} onClick={() => setOpen(true)}>Rà soát</button>;
  return (
    <div className="mt-1 space-y-1 rounded-md border border-border p-2 text-xs">
      <div className="flex flex-wrap items-end gap-2">
        <ScoreSelects l={l} i={i} setL={setL} setI={setI} />
        <label className="block">Trạng thái<select className={cn(ui.input, 'mt-1 block w-40')} value={status} onChange={(ev) => setStatus(ev.target.value as RiskEntryStatus)}>{RISK_ENTRY_STATUSES.map((s) => <option key={s} value={s}>{RISK_ENTRY_STATUS_LABEL[s]}</option>)}</select></label>
        {status !== 'CLOSED' && <label className="block">Hạn rà soát mới<div className="w-36"><DateInput className={cn(ui.input, 'mt-1')} value={due} min={today} onChange={(ev) => setDue(ev.target.value)} /></div></label>}
      </div>
      <input className={cn(ui.input, 'w-full')} value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={2000} placeholder="Nhận xét rà soát (ít nhất 5 ký tự)" aria-label="Nhận xét rà soát (ít nhất 5 ký tự)" />
      <div className="flex gap-2">
        <GuardButton className={ui.small} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={async () => {
          if (status === 'CLOSED' && !(await ask({ action: 'gov.risk_close', subject: `${e.code} ${e.title}`, details: ['Rủi ro đã đóng không rà soát lại được, cần thì ghi rủi ro mới'] }))) return;
          go(() => reviewRisk(e.id, { likelihood: l, impact: i, status, note: note.trim(), reviewDue: status !== 'CLOSED' && due ? due : undefined }), status === 'CLOSED' ? 'Đã đóng rủi ro' : 'Đã ghi rà soát', () => setOpen(false));
        }}>Ghi rà soát</GuardButton>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Bỏ</button>
      </div>
      {node}
    </div>
  );
}
