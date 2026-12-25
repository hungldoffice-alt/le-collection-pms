'use client';
import { FileInput } from '@/components/pms/file-input';
import { GuardButton } from '@/components/pms/guard-button';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LIABILITY_ADDENDUM_KINDS, LIABILITY_ADDENDUM_LABEL, LIABILITY_CATEGORIES, LIABILITY_CATEGORY_LABEL, LIABILITY_SEVERITIES, LIABILITY_SEVERITY_LABEL, LIABILITY_ZONES, LIABILITY_ZONE_LABEL, WITNESS_ROLES, WITNESS_ROLE_LABEL, fmtDateTime } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addAddendum, createIncident, detachFile, saveIncident, submitIncident, verifyIncident, type VerifyResult } from './actions';
import { TimeInput } from '@/components/pms/time-input';

/** Giờ Việt Nam ↔ ISO */
const vnParts = (iso?: string | null) => {
  if (!iso) return { date: '', time: '' };
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
};
const toIso = (date: string, time: string) => (date ? new Date(`${date}T${time || '00:00'}:00+07:00`).toISOString() : undefined);
const tri = (v: boolean | null) => (v === null ? '' : v ? '1' : '0');
const fromTri = (s: string) => (s === '' ? null : s === '1');

export function NewIncident({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.primary} disabled={busy} onClick={() => start(async () => { const r = await createIncident(propertyId); setErr(r.error); if (r.data) router.push(`/liability?property=${propertyId}&id=${r.data.id}`); })}>Lập hồ sơ sự cố</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

type Witness = { name: string; role: string; contact: string | null; statement: string };
type Cctv = { camera: string; from: string; to: string; note: string | null };
export type DraftView = {
  id: string; occurredAt: string; zone: string; zoneDetail: string | null; category: string; severity: string; personName: string; description: string;
  firstAidGiven: boolean | null; firstAidDetail: string | null; medicalReferral: boolean | null; hospitalName: string | null; ambulanceCalled: boolean; policeNotified: boolean; policeRef: string | null;
  witnesses: Witness[]; cctv: Cctv[]; noCctvReason: string | null; submitErrors: string[];
};

/** Nháp hồ sơ: mọi trường lưu được dần; nộp khi đủ (máy kiểm lại) */
export function DraftForm({ d, overwriteDays }: { d: DraftView; overwriteDays: number }) {
  const ask = useConfirm();
  const at = vnParts(d.occurredAt);
  const [f, setF] = useState({
    date: at.date, time: at.time, zone: d.zone, zoneDetail: d.zoneDetail ?? '', category: d.category, severity: d.severity, personName: d.personName, description: d.description,
    firstAid: tri(d.firstAidGiven), firstAidDetail: d.firstAidDetail ?? '', referral: tri(d.medicalReferral), hospitalName: d.hospitalName ?? '', ambulance: d.ambulanceCalled, police: d.policeNotified, policeRef: d.policeRef ?? '', noCctvReason: d.noCctvReason ?? '',
  });
  const [wit, setWit] = useState<Witness[]>(d.witnesses);
  const [cams, setCams] = useState(d.cctv.map((c) => ({ camera: c.camera, fromDate: vnParts(c.from).date, fromTime: vnParts(c.from).time, toDate: vnParts(c.to).date, toTime: vnParts(c.to).time, note: c.note ?? '' })));
  const [errors, setErrors] = useState<string[]>(d.submitErrors);
  const [err, setErr] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [busy, start] = useTransition();
  const set = (k: keyof typeof f, v: string | boolean) => { setSaved(false); setF({ ...f, [k]: v }); };
  const body = () => ({
    occurredAt: toIso(f.date, f.time), zone: f.zone, zoneDetail: f.zoneDetail || null, category: f.category, severity: f.severity, personName: f.personName, description: f.description,
    firstAidGiven: fromTri(f.firstAid), firstAidDetail: f.firstAidDetail || null, medicalReferral: fromTri(f.referral), hospitalName: f.hospitalName || null, ambulanceCalled: f.ambulance, policeNotified: f.police, policeRef: f.policeRef || null,
    witnesses: wit.filter((w) => w.name.trim() || w.statement.trim()).map((w) => ({ ...w, contact: w.contact || null })),
    cctv: cams.filter((c) => c.camera.trim()).map((c) => ({ camera: c.camera, from: toIso(c.fromDate, c.fromTime), to: toIso(c.toDate || c.fromDate, c.toTime), note: c.note || null })),
    noCctvReason: f.noCctvReason || null,
  });
  const save = async () => {
    const r = await saveIncident(d.id, body());
    setErr(r.error);
    if (r.data) { setErrors(r.data.submitErrors); setSaved(true); }
    return r;
  };
  const sel = (k: 'zone' | 'category' | 'severity', opts: readonly string[], labels: Record<string, string>) => (
    <select className={ui.input} aria-label={({ zone: 'Khu vực', category: 'Loại sự cố', severity: 'Mức độ' } as const)[k]} value={f[k]} onChange={(e) => set(k, e.target.value)}>{opts.map((o) => <option key={o} value={o}>{labels[o]}</option>)}</select>
  );
  return (
    <div className="space-y-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs">Ngày xảy ra<DateInput value={f.date} onChange={(e) => set('date', e.target.value)} className={ui.input} /></label>
        <label className="block text-xs">Giờ<TimeInput className={ui.input} value={f.time} onChange={(e) => set('time', e.target.value)} /></label>
        <label className="block text-xs">Mức độ{sel('severity', LIABILITY_SEVERITIES, LIABILITY_SEVERITY_LABEL)}</label>
        <label className="block text-xs">Khu vực{sel('zone', LIABILITY_ZONES, LIABILITY_ZONE_LABEL)}</label>
        <label className="block text-xs sm:col-span-2">Vị trí cụ thể<input className={ui.input} value={f.zoneDetail} onChange={(e) => set('zoneDetail', e.target.value)} maxLength={200} placeholder="VD: bậc thang lên hồ bơi phía đông" /></label>
        <label className="block text-xs">Loại sự cố{sel('category', LIABILITY_CATEGORIES, LIABILITY_CATEGORY_LABEL)}</label>
        <label className="block text-xs sm:col-span-2">Người bị ảnh hưởng<input className={ui.input} value={f.personName} onChange={(e) => set('personName', e.target.value)} maxLength={160} /></label>
      </div>
      <label className="block text-xs">Diễn biến (ai, ở đâu, làm gì, ra sao; ghi sự việc, không suy đoán lỗi)<textarea className={cn(ui.input, 'h-28')} value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={8000} /></label>

      <fieldset className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
        <legend className="px-1 text-xs font-medium">Sơ cứu, y tế, công an</legend>
        <label className="block text-xs">Có sơ cứu không
          <select className={ui.input} value={f.firstAid} onChange={(e) => set('firstAid', e.target.value)}><option value="">Chưa ghi</option><option value="1">Có</option><option value="0">Không</option></select>
        </label>
        <label className="block text-xs">Sơ cứu thế nào, ai làm<input className={ui.input} value={f.firstAidDetail} onChange={(e) => set('firstAidDetail', e.target.value)} disabled={f.firstAid !== '1'} maxLength={2000} /></label>
        <label className="block text-xs">Có chuyển cơ sở y tế không
          <select className={ui.input} value={f.referral} onChange={(e) => set('referral', e.target.value)}><option value="">Chưa ghi</option><option value="1">Có</option><option value="0">Không</option></select>
        </label>
        <label className="block text-xs">Tên cơ sở y tế<input className={ui.input} value={f.hospitalName} onChange={(e) => set('hospitalName', e.target.value)} disabled={f.referral !== '1'} maxLength={200} /></label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.ambulance} onChange={(e) => set('ambulance', e.target.checked)} /> Đã gọi cấp cứu 115</label>
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.police} onChange={(e) => set('police', e.target.checked)} /> Đã báo công an</label>
          {f.police && <input className={ui.input} value={f.policeRef} onChange={(e) => set('policeRef', e.target.value)} placeholder="Đơn vị công an / số biên bản" aria-label="Đơn vị công an / số biên bản" maxLength={200} />}
        </div>
      </fieldset>

      <fieldset className="space-y-2 rounded-lg border border-border p-3">
        <legend className="px-1 text-xs font-medium">Nhân chứng</legend>
        {wit.map((w, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-4">
            <input className={ui.input} placeholder="Tên" aria-label="Tên nhân chứng" value={w.name} onChange={(e) => setWit(wit.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} maxLength={120} />
            <select className={ui.input} aria-label="Là" value={w.role} onChange={(e) => setWit(wit.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}>{WITNESS_ROLES.map((r) => <option key={r} value={r}>{WITNESS_ROLE_LABEL[r]}</option>)}</select>
            <input className={ui.input} placeholder="Liên hệ (tuỳ chọn)" aria-label="Liên hệ" value={w.contact ?? ''} onChange={(e) => setWit(wit.map((x, j) => (j === i ? { ...x, contact: e.target.value } : x)))} maxLength={120} />
            <button type="button" className={ui.ghost} onClick={() => setWit(wit.filter((_, j) => j !== i))}>Bỏ</button>
            <textarea className={cn(ui.input, 'h-16 sm:col-span-4')} placeholder="Lời kể của nhân chứng" aria-label="Lời kể" value={w.statement} onChange={(e) => setWit(wit.map((x, j) => (j === i ? { ...x, statement: e.target.value } : x)))} maxLength={4000} />
          </div>
        ))}
        <button type="button" className={ui.small} onClick={() => setWit([...wit, { name: '', role: 'STAFF', contact: null, statement: '' }])}>Thêm nhân chứng</button>
      </fieldset>

      <fieldset className="space-y-2 rounded-lg border border-border p-3">
        <legend className="px-1 text-xs font-medium">Camera</legend>
        <p className="text-xs text-muted-foreground">Đầu ghi tự ghi đè sau khoảng {overwriteDays} ngày: ghi đoạn camera ngay để trích xuất trước hạn.</p>
        {cams.map((c, i) => {
          const upd = (k: keyof typeof c, v: string) => setCams(cams.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
          return (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <label className="block text-xs">Camera<input className={cn(ui.input, 'block w-36')} value={c.camera} onChange={(e) => upd('camera', e.target.value)} maxLength={80} /></label>
              <label className="block text-xs">Từ<div className="w-36"><DateInput value={c.fromDate} onChange={(e) => upd('fromDate', e.target.value)} className={ui.input} /></div></label>
              <TimeInput className={cn(ui.input, 'w-28')} aria-label="Giờ bắt đầu" value={c.fromTime} onChange={(e) => upd('fromTime', e.target.value)} />
              <label className="block text-xs">Đến<div className="w-36"><DateInput value={c.toDate} onChange={(e) => upd('toDate', e.target.value)} className={ui.input} /></div></label>
              <TimeInput className={cn(ui.input, 'w-28')} aria-label="Giờ kết thúc" value={c.toTime} onChange={(e) => upd('toTime', e.target.value)} />
              <input className={cn(ui.input, 'w-48')} placeholder="Ghi chú góc quay" aria-label="Ghi chú" value={c.note} onChange={(e) => upd('note', e.target.value)} maxLength={300} />
              <button type="button" className={ui.ghost} onClick={() => setCams(cams.filter((_, j) => j !== i))}>Bỏ</button>
            </div>
          );
        })}
        <button type="button" className={ui.small} onClick={() => setCams([...cams, { camera: '', fromDate: f.date, fromTime: f.time, toDate: f.date, toTime: f.time, note: '' }])}>Thêm đoạn camera</button>
        {cams.length === 0 && <label className="block text-xs">Không có camera thì ghi lý do<input className={ui.input} value={f.noCctvReason} onChange={(e) => set('noCctvReason', e.target.value)} maxLength={500} /></label>}
      </fieldset>

      {errors.length > 0 && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
          <p className="font-medium">Còn thiếu trước khi nộp:</p>
          <ul className="list-disc pl-4">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button className={ui.ghost} disabled={busy} onClick={() => start(async () => { await save(); })}>Lưu nháp</button>
        <button
          className={ui.primary}
          disabled={busy}
          onClick={async () => {
            const ok = await ask({ action: 'sec.liability_submit', subject: 'Hồ sơ sự cố', details: ['Nộp xong không sửa được nữa; thông tin mới ghi bằng phụ lục', 'Toàn văn chỉ quản lý cơ sở, pháp chế, quản trị hệ thống xem được'] });
            if (!ok) return;
            start(async () => {
              const r = await save();
              if (r.error || (r.data && r.data.submitErrors.length)) return;
              const s = await submitIncident(d.id);
              setErr(s.error);
            });
          }}
        >
          Nộp và niêm phong
        </button>
        {saved && <span className="text-xs text-success">Đã lưu nháp</span>}
        {err && <span className="text-xs text-destructive">{err}</span>}
      </div>
    </div>
  );
}

/** Tải tệp: nháp thì vào hồ sơ; đã niêm phong thì thành phụ lục "tệp bổ sung" */
export function UploadFile({ id, sealed }: { id: string; sealed: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState('');
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const file = ref.current?.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch(`/liability/files?id=${id}&label=${encodeURIComponent(label.trim())}`, { method: 'POST', body: fd });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) setMsg({ err: b.message ?? 'Tải lên không được' });
      else { setMsg({ ok: sealed ? 'Đã thêm phụ lục tệp' : 'Đã đính kèm' }); setLabel(''); if (ref.current) ref.current.value = ''; router.refresh(); }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <FileInput ref={ref} accept="image/jpeg,image/png,image/webp,application/pdf" />
      <input className={cn(ui.input, 'w-48')} placeholder="Tên tệp (VD: ảnh hiện trường)" aria-label="Tên tệp" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} />
      <button className={ui.small} disabled={busy} onClick={send}>{busy ? 'Đang tải…' : sealed ? 'Thêm tệp bổ sung' : 'Đính kèm'}</button>
      {msg.ok && <span className="text-xs text-success">{msg.ok}</span>}
      {msg.err && <span className="text-xs text-destructive">{msg.err}</span>}
    </div>
  );
}

export function DetachFile({ id, mediaId }: { id: string; mediaId: string }) {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span>
      <button className={ui.ghost} disabled={busy} onClick={() => start(async () => setErr((await detachFile(id, mediaId)).error))}>Bỏ khỏi hồ sơ</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

export function AddendumForm({ id }: { id: string }) {
  const [kind, setKind] = useState('NOTE');
  const [body, setBody] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <select className={cn(ui.input, 'w-64')} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Loại phụ lục">
          {LIABILITY_ADDENDUM_KINDS.filter((k) => k !== 'ATTACHMENT').map((k) => <option key={k} value={k}>{LIABILITY_ADDENDUM_LABEL[k]}</option>)}
        </select>
      </div>
      <textarea className={cn(ui.input, 'h-20')} value={body} onChange={(e) => setBody(e.target.value)} maxLength={8000} aria-label="Nội dung phụ lục" placeholder="Nội dung bổ sung (ghi ngày giờ, người liên quan)" />
      <div className="flex items-center gap-2">
        <GuardButton className={ui.small} disabled={busy} missing={[body.trim().length < 5 && 'nội dung (ít nhất 5 ký tự)']} onClick={() => start(async () => { const r = await addAddendum(id, kind, body.trim()); setErr(r.error); if (!r.error) setBody(''); })}>Thêm phụ lục</GuardButton>
        {err && <span className="text-xs text-destructive">{err}</span>}
      </div>
    </div>
  );
}

export function VerifySeal({ id }: { id: string }) {
  const [res, setRes] = useState<VerifyResult>();
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="space-y-1 text-sm">
      <button className={ui.ghost} disabled={busy} onClick={() => start(async () => { const r = await verifyIncident(id); setErr(r.error); setRes(r.data); })}>{busy ? 'Đang kiểm…' : 'Kiểm niêm phong'}</button>
      {err && <p className="text-xs text-destructive">{err}</p>}
      {res && (
        <p className={cn('text-xs', res.ok ? 'text-success' : 'text-destructive')}>
          {res.ok ? `Nguyên vẹn: nội dung và ${res.files.length} tệp khớp dấu niêm phong (kiểm lúc ${fmtDateTime(res.checkedAt)}).` : `Không khớp: ${!res.sealOk ? 'nội dung hồ sơ đã khác lúc niêm phong; ' : ''}${res.files.filter((f) => !f.ok).map((f) => `tệp ${f.where.toLowerCase()} ${f.reason}`).join('; ')}`}
        </p>
      )}
    </div>
  );
}
