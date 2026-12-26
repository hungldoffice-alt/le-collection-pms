'use client';
import { useState, useTransition } from 'react';
import { INSPECTION_GAUGE_ITEM, type InspectionKindCode, type InspectionLimits } from '@lc/shared';
import { GuardButton } from '@/components/pms/guard-button';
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
  // Bình chữa cháy: "kim áp suất" đã là một mục trong danh sách tick, cũng là số đo máy chủ cần. Trước đây trang hỏi câu này hai lần
  // (một mục trong danh sách, một ô tick riêng bên dưới); nay mục trong danh sách là số đo, ô riêng chỉ còn khi danh sách không có mục đó.
  const gaugeInList = kind === 'FIRE_EXTINGUISHER' && checklist.includes(INSPECTION_GAUGE_ITEM);
  const gaugeOk = gaugeInList ? ok[INSPECTION_GAUGE_ITEM] : pressureOk;
  const abnormal = failed.length > 0 || (kind === 'FIRE_EXTINGUISHER' && !gaugeOk);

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
    if (kind === 'FIRE_EXTINGUISHER') readings.pressureOk = gaugeOk;
    // kim áp suất đã gửi qua số đo ("Áp suất bình không đạt"), không ghi lần nữa ở mục không đạt
    const failedItems = gaugeInList ? failed.filter((c) => c !== INSPECTION_GAUGE_ITEM) : failed;
    start(async () => {
      const r = await recordInspection(token, { result: abnormal ? 'ABNORMAL' : 'OK', photoAssetId: photo?.id, readings: Object.keys(readings).length ? readings : undefined, failedItems: failedItems.length ? failedItems : undefined, notes: notes.trim() || undefined });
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
            <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={ok[c]} onChange={(e) => setOk((x) => ({ ...x, [c]: e.target.checked }))} />{c}
          </label>
        ))}
      </fieldset>
      {kind === 'POOL' && <>{num('ph', 'pH', `${limits.poolPhMin}–${limits.poolPhMax}`)}{num('chlorinePpm', 'Clo dư (ppm)', `${limits.poolChlorineMin}–${limits.poolChlorineMax}`)}</>}
      {kind === 'GENERATOR' && num('fuelPct', 'Nhiên liệu (%)', `tối thiểu ${limits.generatorFuelMinPct}%`)}
      {kind === 'FIRE_EXTINGUISHER' && !gaugeInList && <label className="flex min-h-touch items-center gap-2 rounded-md border border-border px-3 text-sm"><input type="checkbox" className="size-5 shrink-0 accent-primary" checked={pressureOk} onChange={(e) => setPressureOk(e.target.checked)} />{INSPECTION_GAUGE_ITEM}</label>}
      <div className="space-y-2">
        <label className={cn(ui.ghost, 'w-full cursor-pointer justify-center')}>
          {uploading ? 'Đang tải ảnh…' : photo ? 'Chụp lại' : `Chụp ảnh tại chỗ${requiresPhoto ? ' (bắt buộc)' : ''}`}
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => void takePhoto(e.target.files?.[0])} />
        </label>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img src={photo.preview} alt="Ảnh vừa chụp" className="max-h-48 rounded-md" />}
      </div>
      <label className="block text-sm">Ghi chú<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} className={cn(ui.input, 'mt-1 h-auto w-full')} /></label>
      {/* Nút luôn bấm được: điểm bắt buộc ảnh mà chưa chụp thì nói rõ ngay dưới nút, không để nút mờ */}
      <div className="flex flex-col gap-2">
        <GuardButton className={cn(ui.primary, 'w-full')} disabled={busy || uploading} blocked={requiresPhoto && !photo && 'Điểm này bắt buộc có ảnh: bấm "Chụp ảnh tại chỗ" ở trên rồi mới ghi kết quả.'} onClick={submit}>{abnormal ? 'Ghi BẤT THƯỜNG' : 'Ghi kết quả'}</GuardButton>
      </div>
      {msg.err && <p role="alert" className="text-sm font-medium text-destructive">{msg.err}</p>}
    </div>
  );
}
