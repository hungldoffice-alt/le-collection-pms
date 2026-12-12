'use client';
import { useState, useTransition } from 'react';
import type { InspectionKindCode, InspectionLimits } from '@lc/shared';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { recordInspection } from '../../actions';

/** Danh sách tick, số đo, ảnh chụp tại chỗ (camera sau điện thoại). Máy chủ tự đánh dấu bất thường khi số đo ngoài ngưỡng. */
export function ScanForm({ token, kind, checklist, limits, requiresPhoto }: { token: string; kind: InspectionKindCode; checklist: string[]; limits: InspectionLimits; requiresPhoto: boolean }) {
  const [ok, setOk] = useState<Record<string, boolean>>(() => Object.fromEntries(checklist.map((c) => [c, true])));
  const [read, setRead] = useState<{ ph?: string; chlorinePpm?: string; fuelPct?: string }>({});
  const [pressureOk, setPressureOk] = useState(true);
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<{ id: string; preview: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  const failed = checklist.filter((c) => !ok[c]);

  async function takePhoto(f: File | undefined) {
    if (!f) return;
    setUploading(true);
    setMsg({});
    try {
      const fd = new FormData();
      fd.set('file', f);
      const r = await fetch(`/inspections/scan/${encodeURIComponent(token)}/photo`, { method: 'POST', body: fd });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg({ err: Array.isArray(b.message) ? b.message.join(', ') : b.message ?? 'Không tải được ảnh' });
      setPhoto({ id: b.photoAssetId, preview: URL.createObjectURL(f) });
    } finally {
      setUploading(false);
    }
  }

  function submit() {
    const readings: Record<string, number | boolean> = {};
    for (const [k, v] of Object.entries(read)) if (v !== undefined && v !== '') readings[k] = Number(v.replace(',', '.'));
    if (kind === 'FIRE_EXTINGUISHER') readings.pressureOk = pressureOk;
    start(async () => {
      const r = await recordInspection(token, { result: failed.length ? 'ABNORMAL' : 'OK', photoAssetId: photo?.id, readings: Object.keys(readings).length ? readings : undefined, failedItems: failed.length ? failed : undefined, notes: notes.trim() || undefined });
      if (r.error) return setMsg({ err: r.error });
      setMsg({ ok: r.result === 'OK' ? 'Đã ghi: đạt' : `Đã ghi: BẤT THƯỜNG, đã báo quản lý${r.issues?.length ? ` (${r.issues.join('; ')})` : ''}` });
    });
  }

  const num = (k: 'ph' | 'chlorinePpm' | 'fuelPct', label: string, hint: string) => (
    <label className="block text-sm">{label} <span className="text-xs text-muted-foreground">({hint})</span>
      <input inputMode="decimal" value={read[k] ?? ''} onChange={(e) => setRead((x) => ({ ...x, [k]: e.target.value }))} className={cn(ui.input, 'mt-1 w-full')} />
    </label>
  );

  if (msg.ok) return <p className="rounded-md border border-success/40 bg-success/10 p-4 text-sm font-medium">{msg.ok}</p>;
  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Bỏ tick mục không đạt</legend>
        {checklist.map((c) => (
          <label key={c} className="flex min-h-touch items-center gap-2 rounded-md border border-border px-3 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={ok[c]} onChange={(e) => setOk((x) => ({ ...x, [c]: e.target.checked }))} />{c}
          </label>
        ))}
      </fieldset>
      {kind === 'POOL' && <>{num('ph', 'pH', `${limits.poolPhMin}–${limits.poolPhMax}`)}{num('chlorinePpm', 'Clo dư (ppm)', `${limits.poolChlorineMin}–${limits.poolChlorineMax}`)}</>}
      {kind === 'GENERATOR' && num('fuelPct', 'Nhiên liệu (%)', `tối thiểu ${limits.generatorFuelMinPct}%`)}
      {kind === 'FIRE_EXTINGUISHER' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={pressureOk} onChange={(e) => setPressureOk(e.target.checked)} />Kim áp suất ở vùng xanh</label>}
      <div className="space-y-2">
        <label className={cn(ui.ghost, 'w-full cursor-pointer justify-center')}>
          {uploading ? 'Đang tải ảnh…' : photo ? 'Chụp lại' : `Chụp ảnh tại chỗ${requiresPhoto ? ' (bắt buộc)' : ''}`}
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => void takePhoto(e.target.files?.[0])} />
        </label>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img src={photo.preview} alt="Ảnh vừa chụp" className="max-h-48 rounded-md" />}
      </div>
      <label className="block text-sm">Ghi chú<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} className={cn(ui.input, 'mt-1 h-auto w-full')} /></label>
      <button className={cn(ui.primary, 'w-full')} disabled={busy || uploading || (requiresPhoto && !photo)} onClick={submit}>{failed.length ? 'Ghi BẤT THƯỜNG' : 'Ghi kết quả'}</button>
      {msg.err && <p role="alert" className="text-sm text-destructive">{msg.err}</p>}
    </div>
  );
}
