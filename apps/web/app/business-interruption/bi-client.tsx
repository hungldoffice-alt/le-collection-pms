'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { DISRUPTION_KIND_LABEL, DISRUPTION_KINDS, type DisruptionKindCode } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { linkAdvisory, recordAdvisory, verifyAdvisory, voidAdvisory } from './actions';

type Ev = { id: string; title: string };
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Ngày dd/mm + giờ HH:MM theo giờ Việt Nam -> ISO có múi giờ +07:00 */
const iso = (d: string, t: string) => (d && HM.test(t) ? `${d}T${t}:00+07:00` : '');

/** Ghi bản tin bão / dừng tàu, bay / mất điện từ nguồn chính thức (cơ quan phát, số hiệu, giờ) */
export function AdvisoryForm({ pid, events, today }: { pid: string; events: Ev[]; today: string }) {
  const [f, setF] = useState({ kind: 'TYPHOON_ALERT' as DisruptionKindCode, title: '', level: '', source: '', reference: '', sd: today, st: '06:00', ed: '', et: '', outageHours: '', ev: '' });
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const startsAt = iso(f.sd, f.st);
  const endsAt = f.ed ? iso(f.ed, f.et || '23:59') : '';
  const ok = f.title.trim().length >= 3 && f.source.trim().length >= 3 && f.reference.trim().length >= 3 && !!startsAt && (!f.outageHours || /^\d{1,4}(\.\d{1,2})?$/.test(f.outageHours));
  const save = () => start(async () => {
    const r = await recordAdvisory(pid, { kind: f.kind, title: f.title.trim(), level: f.level.trim() || undefined, source: f.source.trim(), reference: f.reference.trim(), startsAt, ...(endsAt ? { endsAt } : {}), ...(f.kind === 'GRID_OUTAGE' && f.outageHours ? { outageHours: f.outageHours } : {}), ...(f.ev ? { forceMajeureEventId: f.ev } : {}) });
    setMsg(r.error ?? 'Đã ghi bản tin, chờ quản lý xác minh');
    if (!r.error) setF({ ...f, title: '', level: '', reference: '', outageHours: '' });
  });
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-xs text-muted-foreground">Loại<select className={ui.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as DisruptionKindCode })}>{DISRUPTION_KINDS.map((k) => <option key={k} value={k}>{DISRUPTION_KIND_LABEL[k]}</option>)}</select></label>
        <label className="block text-xs text-muted-foreground sm:col-span-2">Nội dung<input className={ui.input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Tin bão khẩn cấp cơn bão số 6" /></label>
        <label className="block text-xs text-muted-foreground">Cơ quan phát<input className={ui.input} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="Trung tâm Dự báo KTTV quốc gia" /></label>
        <label className="block text-xs text-muted-foreground">Số hiệu / đường dẫn<input className={ui.input} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Tin số 12/KTTV" /></label>
        <label className="block text-xs text-muted-foreground">Cấp độ (nếu có)<input className={ui.input} value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} placeholder="Cấp độ rủi ro 4" /></label>
        <label className="block text-xs text-muted-foreground">Bắt đầu ngày<DateInput className={ui.input} value={f.sd} onChange={(e) => setF({ ...f, sd: e.target.value })} /></label>
        <label className="block text-xs text-muted-foreground">giờ (HH:MM)<input className={ui.input} value={f.st} onChange={(e) => setF({ ...f, st: e.target.value })} /></label>
        <label className="block text-xs text-muted-foreground">Kết thúc ngày (nếu đã biết)<DateInput className={ui.input} value={f.ed} onChange={(e) => setF({ ...f, ed: e.target.value })} /></label>
        <label className="block text-xs text-muted-foreground">giờ kết thúc<input className={ui.input} value={f.et} onChange={(e) => setF({ ...f, et: e.target.value })} placeholder="18:00" /></label>
        {f.kind === 'GRID_OUTAGE' && <label className="block text-xs text-muted-foreground">Số giờ mất điện<input className={ui.input} inputMode="decimal" value={f.outageHours} onChange={(e) => setF({ ...f, outageHours: e.target.value.replace(',', '.') })} /></label>}
        {events.length > 0 && <label className="block text-xs text-muted-foreground">Sự kiện bất khả kháng<select className={ui.input} value={f.ev} onChange={(e) => setF({ ...f, ev: e.target.value })}><option value="">(chưa gắn)</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>}
      </div>
      <GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={save}>Ghi bản tin</GuardButton>
      {msg && <p role="status" className="text-sm text-muted-foreground">{msg}</p>}
    </div>
  );
}

/** Xác minh (quản lý, khác người ghi), gắn sự kiện (khi chưa xác minh), huỷ có lý do */
export function AdvisoryActions({ a, events, canRecord, canVerify, me }: { a: { id: string; title: string; recordedBy: string; verifiedAt: string | null; voidedAt: string | null; forceMajeureEventId: string | null }; events: Ev[]; canRecord: boolean; canVerify: boolean; me: string }) {
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (a.voidedAt) return null;
  const done = (p: Promise<{ error?: string }>) => start(async () => setErr((await p).error ?? ''));
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {!a.verifiedAt && canVerify && a.recordedBy !== me && <button className={ui.small} disabled={pending} onClick={async () => { if (await ask({ action: 'bi.disruption_verify', subject: a.title, details: ['Đã đối chiếu với bản tin gốc'] })) done(verifyAdvisory(a.id)); }}>Xác minh</button>}
      {!a.verifiedAt && canRecord && events.length > 0 && (
        <select aria-label="Gắn sự kiện" className={cn(ui.input, 'w-56')} value={a.forceMajeureEventId ?? ''} disabled={pending} onChange={(e) => done(linkAdvisory(a.id, e.target.value || null))}>
          <option value="">(chưa gắn sự kiện)</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
        </select>
      )}
      {(a.verifiedAt ? canVerify : canRecord) && <button className={ui.small} disabled={pending} onClick={async () => { const ok = await ask({ action: 'bi.disruption_void', subject: a.title }); if (ok?.reason) done(voidAdvisory(a.id, ok.reason)); }}>Huỷ</button>}
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
