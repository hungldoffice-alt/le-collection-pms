'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { discardAudit, reopenCapa, resolveCapa, saveScores, startAudit, submitAudit, verifyCapa } from './actions';

/** Tải ảnh (riêng tư) lên kho ảnh của cơ sở, trả mã ảnh */
export async function uploadQaPhoto(pid: string, f: File): Promise<{ photoId?: string; error?: string }> {
  const fd = new FormData();
  fd.append('file', f);
  const r = await fetch(`/qa/photo?p=${encodeURIComponent(pid)}`, { method: 'POST', body: fd });
  const j = (await r.json().catch(() => ({}))) as { photoId?: string; message?: string | string[] };
  if (!r.ok || !j.photoId) return { error: Array.isArray(j.message) ? j.message.join(', ') : j.message ?? 'Không tải được ảnh' };
  return { photoId: j.photoId };
}

export function PhotoPick({ pid, value, onChange, label = 'Chọn ảnh' }: { pid: string; value: string | null; onChange: (id: string) => void; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      {value && <a className="underline" href={`/media/file/${encodeURIComponent(pid)}/${value}`} target="_blank" rel="noreferrer">Xem ảnh</a>}
      <label className={cn(ui.small, 'cursor-pointer')}>
        {busy ? 'Đang tải…' : value ? 'Đổi ảnh' : label}
        <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" disabled={busy} onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setBusy(true);
          const r = await uploadQaPhoto(pid, f);
          setBusy(false);
          setErr(r.error ?? '');
          if (r.photoId) onChange(r.photoId);
        }} />
      </label>
      {err && <span className="text-destructive">{err}</span>}
    </span>
  );
}

export function StartAudit({ pid, templates }: { pid: string; templates: { id: string; label: string }[] }) {
  const router = useRouter();
  const [t, setT] = useState(templates[0]?.id ?? '');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (!templates.length) return <p className="text-sm text-muted-foreground">Chưa có bộ tiêu chuẩn đang dùng.</p>;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block text-xs text-muted-foreground">Bộ tiêu chuẩn<select className={cn(ui.input, 'w-72')} value={t} onChange={(e) => setT(e.target.value)}>{templates.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      <button className={ui.primary} disabled={pending} onClick={() => start(async () => {
        const r = await startAudit(pid, t);
        if (r.error || !r.data) return setErr(r.error ?? 'Không bắt đầu được');
        router.push(`/qa/${r.data.id}`);
      })}>Bắt đầu lượt kiểm hôm nay</button>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
}

type Item = { id: string; code: string; zone: string; zoneLabel: string; label: string; weight: number; photoRequired: boolean; score: number | null; notApplicable: boolean; note: string | null; photoId: string | null };

/** Chấm điểm từng tiêu chí (0–100), không áp dụng, ghi phát hiện, ảnh; lưu nháp hoặc nộp */
export function AuditScoring({ id, pid, threshold, items }: { id: string; pid: string; threshold: number; items: Item[] }) {
  const router = useRouter();
  const ask = useConfirm();
  const [v, setV] = useState(() => Object.fromEntries(items.map((i) => [i.id, { score: i.score === null ? '' : String(i.score), na: i.notApplicable, note: i.note ?? '', photoId: i.photoId }])));
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const set = (k: string, patch: Partial<(typeof v)[string]>) => setV((o) => ({ ...o, [k]: { ...o[k], ...patch } }));
  const payload = () => items.map((i) => {
    const x = v[i.id];
    return { id: i.id, ...(x.na ? { notApplicable: true } : { notApplicable: false, score: x.score === '' ? null : Math.max(0, Math.min(100, +x.score)) }), note: x.note, ...(x.photoId ? { photoId: x.photoId } : {}) };
  });
  const save = () => start(async () => { const r = await saveScores(id, payload()); setMsg(r.error ?? 'Đã lưu nháp'); });
  const submit = async () => {
    const low = items.filter((i) => !v[i.id].na && v[i.id].score !== '' && +v[i.id].score < threshold).length;
    if (!(await ask({ action: 'qa.audit_submit', subject: `${items.length} tiêu chí`, details: [low ? `${low} tiêu chí dưới ${threshold} điểm sẽ thành phiếu khắc phục` : 'Không có tiêu chí dưới ngưỡng'] }))) return;
    start(async () => {
      const s = await saveScores(id, payload());
      if (s.error) return setMsg(s.error);
      const r = await submitAudit(id);
      if (r.error) return setMsg(r.error);
      setMsg(`Đã nộp: ${r.data?.score} điểm, ${r.data?.capasCreated} phiếu khắc phục`);
      router.refresh();
    });
  };
  const discard = () => start(async () => { const r = await discardAudit(id); if (r.error) return setMsg(r.error); router.push(`/qa?property=${pid}`); });
  const zones = [...new Set(items.map((i) => i.zone))];
  return (
    <div className="space-y-4">
      {zones.map((z) => (
        <section key={z} className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-medium">{items.find((i) => i.zone === z)?.zoneLabel}</h2>
          <ul className="divide-y">
            {items.filter((i) => i.zone === z).map((i) => {
              const x = v[i.id];
              const low = !x.na && x.score !== '' && +x.score < threshold;
              return (
                <li key={i.id} className="space-y-1 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span><span className="text-muted-foreground">{i.code}</span> {i.label} <span className="text-xs text-muted-foreground">· trọng số {i.weight}{i.photoRequired ? ' · bắt buộc ảnh' : ''}</span></span>
                    <span className="inline-flex items-center gap-2">
                      <input aria-label={`Điểm ${i.code}`} inputMode="numeric" disabled={x.na} className={cn(ui.input, 'w-20 text-right', low && 'border-destructive')} value={x.score} onChange={(e) => set(i.id, { score: e.target.value.replace(/\D/g, '').slice(0, 3) })} placeholder="0–100" />
                      <label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={x.na} onChange={(e) => set(i.id, { na: e.target.checked, score: e.target.checked ? '' : x.score })} />Không áp dụng</label>
                    </span>
                  </div>
                  {!x.na && (low || i.photoRequired || x.note || x.photoId) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input aria-label={`Phát hiện ${i.code}`} className={cn(ui.input, 'min-w-64 flex-1', low && !x.note.trim() && 'border-destructive')} value={x.note} onChange={(e) => set(i.id, { note: e.target.value })} placeholder={low ? 'Ghi phát hiện (bắt buộc khi dưới ngưỡng)' : 'Ghi chú'} />
                      <PhotoPick pid={pid} value={x.photoId} onChange={(photoId) => set(i.id, { photoId })} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button className={ui.ghost} disabled={pending} onClick={save}>Lưu nháp</button>
        <button className={ui.primary} disabled={pending} onClick={submit}>Nộp lượt kiểm</button>
        <button className={ui.small} disabled={pending} onClick={discard}>Bỏ lượt nháp</button>
        {msg && <span role="status" className="text-sm text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

type Capa = { id: string; title: string; status: 'OPEN' | 'RESOLVED' | 'VERIFIED'; resolvedBy: string | null };

/** Ghi khắc phục (bộ phận) / kiểm lại đạt hoặc trả về (quản lý, khác người khắc phục) */
export function CapaActions({ pid, capa, canResolve, canVerify, me }: { pid: string; capa: Capa; canResolve: boolean; canVerify: boolean; me: string }) {
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ rootCause: '', correctiveAction: '', preventiveAction: '', evidencePhotoId: '' });
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const done = (p: Promise<{ error?: string }>) => start(async () => { const r = await p; setErr(r.error ?? ''); if (!r.error) setOpen(false); });
  if (capa.status === 'VERIFIED') return null;
  if (capa.status === 'OPEN') {
    if (!canResolve) return null;
    const ok = f.rootCause.trim().length >= 10 && f.correctiveAction.trim().length >= 10 && f.preventiveAction.trim().length >= 10 && !!f.evidencePhotoId;
    return !open ? <button className={ui.small} onClick={() => setOpen(true)}>Ghi khắc phục</button> : (
      <div className="w-full space-y-1">
        <input aria-label="Nguyên nhân gốc" className={ui.input} value={f.rootCause} onChange={(e) => setF({ ...f, rootCause: e.target.value })} placeholder="Nguyên nhân gốc (ít nhất 10 ký tự)" />
        <input aria-label="Cách khắc phục" className={ui.input} value={f.correctiveAction} onChange={(e) => setF({ ...f, correctiveAction: e.target.value })} placeholder="Đã sửa thế nào" />
        <input aria-label="Cách phòng ngừa" className={ui.input} value={f.preventiveAction} onChange={(e) => setF({ ...f, preventiveAction: e.target.value })} placeholder="Làm gì để không lặp lại" />
        <div className="flex flex-wrap items-center gap-2">
          <PhotoPick pid={pid} value={f.evidencePhotoId || null} onChange={(id) => setF({ ...f, evidencePhotoId: id })} label="Ảnh sau khi sửa" />
          <GuardButton className={ui.primary} disabled={pending} missing={[!ok]} onClick={() => done(resolveCapa(capa.id, f))}>Lưu khắc phục</GuardButton>
        </div>
        {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      </div>
    );
  }
  if (!canVerify) return <span className="text-xs text-muted-foreground">Chờ quản lý kiểm lại</span>;
  if (capa.resolvedBy === me) return <span className="text-xs text-muted-foreground">Người khác kiểm lại (bạn đã khắc phục)</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button className={ui.small} disabled={pending} onClick={async () => { if (await ask({ action: 'qa.capa_verify', subject: capa.title })) done(verifyCapa(capa.id)); }}>Đạt</button>
      {!open ? <button className={ui.small} disabled={pending} onClick={() => setOpen(true)}>Chưa đạt</button> : (
        <>
          <input aria-label="Lý do chưa đạt" className={cn(ui.input, 'w-64')} value={f.rootCause} onChange={(e) => setF({ ...f, rootCause: e.target.value })} placeholder="Lý do chưa đạt (ít nhất 10 ký tự)" />
          <button className={ui.small} disabled={pending || f.rootCause.trim().length < 10} onClick={async () => { if (await ask({ action: 'qa.capa_reopen', subject: capa.title, details: [f.rootCause.trim()] })) done(reopenCapa(capa.id, f.rootCause.trim())); }}>Trả về làm lại</button>
        </>
      )}
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
