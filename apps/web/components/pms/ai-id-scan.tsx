'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, Loader2, Sparkles, X } from 'lucide-react';
import { ID_DOC_KIND_LABEL, OCR_MAX_IMAGES, type ScannedId } from '@lc/shared';
import type { AiOcrPerson, AiOcrResult } from '@/app/ai/types';
import { DateInput } from '@/components/pms/date-input';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type Pic = { id: number; blob: Blob; url: string };
type Draft = ScannedId;
const FIELD_LABEL: Record<string, string> = { fullName: 'Họ và tên', idNumber: 'Số giấy tờ', dateOfBirth: 'Ngày sinh', gender: 'Giới tính', nationality: 'Quốc tịch', address: 'Nơi thường trú', visaType: 'Loại thị thực', entryDate: 'Ngày nhập cảnh', entryPort: 'Cửa khẩu' };

/** Thu ảnh về cạnh dài 2000 px, JPEG: đủ nét để đọc chữ, nhẹ để gửi (ảnh chỉ dùng cho lần đọc này) */
async function shrink(file: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return await new Promise<Blob>((ok) => c.toBlob((b) => ok(b ?? file), 'image/jpeg', 0.88));
  } catch {
    return file;
  }
}

let seq = 0;

/**
 * Đọc CCCD / hộ chiếu / thị thực bằng AI (bộ AI 13/12/2026). Chỉ dùng khi máy không đọc được mã QR / MRZ:
 * lễ tân xác nhận đã thử quét tại máy và khách đồng ý gửi ảnh cho nhà cung cấp AI. Ảnh không được lưu ở đâu.
 * Kết quả hiện cạnh ảnh để đối chiếu: ô AI không chắc chắn tô vàng, ô bắt buộc còn trống tô đỏ; sửa xong mới áp dụng.
 */
export function AiIdScan({ propertyId, provider, initial, localTried = false, multiple, onApply }: { propertyId?: string; provider?: string | null; initial?: Blob[]; localTried?: boolean; multiple: boolean; onApply: (list: ScannedId[]) => void }) {
  const [pics, setPics] = useState<Pic[]>([]);
  const [consent, setConsent] = useState(false);
  const [tried, setTried] = useState(localTried);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState<AiOcrResult | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [cam, setCam] = useState(false);
  const [over, setOver] = useState(false);
  const urls = useRef<string[]>([]);
  const loaded = useRef(false);

  const add = useCallback(async (files: Blob[]) => {
    setErr('');
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (imgs.length < files.length) setErr('Chỉ nhận ảnh (JPG, PNG, WEBP)');
    const shrunk = await Promise.all(imgs.map(shrink));
    setPics((cur) => {
      const room = OCR_MAX_IMAGES - cur.length;
      if (shrunk.length > room) setErr(`Mỗi lần đọc tối đa ${OCR_MAX_IMAGES} ảnh`);
      return [
        ...cur,
        ...shrunk.slice(0, Math.max(0, room)).map((blob) => {
          const url = URL.createObjectURL(blob);
          urls.current.push(url);
          return { id: ++seq, blob, url };
        }),
      ];
    });
  }, []);

  useEffect(() => {
    // Ảnh ban đầu (ảnh máy không đọc được) chỉ nạp một lần khi mở
    if (initial?.length && !loaded.current) {
      loaded.current = true;
      add(initial);
    }
  }, [add, initial]);
  useEffect(() => {
    const list = urls.current;
    return () => list.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const read = async () => {
    setBusy(true);
    setErr('');
    try {
      const fd = new FormData();
      pics.forEach((p, i) => fd.append('images', p.blob, `anh-${i + 1}.jpg`));
      fd.append('consent', 'true');
      fd.append('localTried', 'true');
      const q = propertyId ? `?property=${encodeURIComponent(propertyId)}` : '';
      const r = await fetch(`/ai/ocr${q}`, { method: 'POST', body: fd });
      const body = (await r.json().catch(() => ({}))) as Partial<AiOcrResult> & { message?: string | string[] };
      if (!r.ok) {
        setErr(Array.isArray(body.message) ? body.message.join(', ') : body.message || 'AI chưa đọc được, thử lại hoặc nhập tay');
        return;
      }
      const out = body as AiOcrResult;
      if (!out.persons.length) {
        setErr('AI không thấy giấy tờ tuỳ thân trong ảnh. Chụp thẳng, rõ nét, đủ sáng rồi thử lại.');
        return;
      }
      setRes(out);
      setDrafts(out.persons.map((p) => ({ ...p.scanned })));
    } catch {
      setErr('Mất kết nối khi gửi ảnh, thử lại');
    } finally {
      setBusy(false);
    }
  };

  if (res) {
    const set = (i: number, k: keyof Draft, v: string) => setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, [k]: v || undefined, lowConfidence: (d.lowConfidence ?? []).filter((x) => x !== k) } : d)));
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          AI đọc {res.images} ảnh, thấy {res.persons.length} người. Đối chiếu từng ô với giấy tờ: <span className="rounded bg-warning/15 px-1 text-warning">ô vàng</span> AI không chắc, <span className="rounded bg-destructive/10 px-1 text-destructive">ô đỏ</span> còn trống.
        </p>
        {res.persons.map((p, i) => (
          <PersonCard key={i} p={p} d={drafts[i]} pics={pics} set={(k, v) => set(i, k, v)} onApply={multiple ? undefined : () => onApply([drafts[i]])} />
        ))}
        <div className="flex flex-wrap gap-2">
          {multiple && (
            <button type="button" className={ui.primary} onClick={() => onApply(drafts)}>
              Áp dụng vào hồ sơ &amp; khai báo lưu trú ({drafts.length} người)
            </button>
          )}
          <button type="button" className={ui.ghost} onClick={() => { setRes(null); setDrafts([]); }}>Đọc lại</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}
        className={cn('rounded-lg border-2 border-dashed p-3 text-center text-sm text-muted-foreground', over && 'border-primary bg-primary/5')}
      >
        {pics.length > 0 && (
          <ul className="mb-3 grid grid-cols-3 gap-2" aria-label="Ảnh đã chọn">
            {pics.map((p, i) => (
              <li key={p.id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`Ảnh ${i + 1}`} className="aspect-[3/2] w-full rounded-md border object-cover" />
                <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-xs text-white">{i + 1}</span>
                <button type="button" aria-label={`Bỏ ảnh ${i + 1}`} className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-white" onClick={() => setPics((xs) => xs.filter((x) => x.id !== p.id))}><X className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        {cam ? (
          <WebcamShot onShot={(b) => add([b])} onClose={() => setCam(false)} />
        ) : (
          <div className="flex flex-col items-center gap-2">
            <ImageUp className="size-6" aria-hidden />
            <span>Kéo thả ảnh vào đây, hoặc</span>
            <div className="flex flex-wrap justify-center gap-2">
              <label className={cn(ui.small, 'cursor-pointer gap-1.5')}>
                <ImageUp className="size-4" aria-hidden />Chọn ảnh
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
              </label>
              <button type="button" className={cn(ui.small, 'gap-1.5')} onClick={() => setCam(true)}><Camera className="size-4" aria-hidden />Chụp bằng camera</button>
            </div>
            <span className="text-xs">CCCD: chụp cả mặt trước và mặt sau. Khách nước ngoài: trang thông tin hộ chiếu, thị thực, dấu nhập cảnh. Tối đa {OCR_MAX_IMAGES} ảnh.</span>
          </div>
        )}
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={tried} disabled={localTried} onChange={(e) => setTried(e.target.checked)} />
        <span>Đã quét mã QR (CCCD) hoặc MRZ (hộ chiếu) tại máy nhưng không đọc được</span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Khách đồng ý gửi ảnh giấy tờ cho {provider || 'nhà cung cấp AI'} đọc. Ảnh chỉ dùng cho lần đọc này, không được lưu.</span>
      </label>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      <GuardButton type="button" className={cn(ui.primary, 'gap-1.5')} disabled={busy || !pics.length || !tried} blocked={(!consent && 'Tích ô xác nhận trước khi bấm.')} onClick={read}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
        {busy ? 'AI đang đọc…' : pics.length ? `Đọc ${pics.length} ảnh bằng AI` : 'Đọc bằng AI'}
      </GuardButton>
    </div>
  );
}

function PersonCard({ p, d, pics, set, onApply }: { p: AiOcrPerson; d: Draft; pics: Pic[]; set: (k: keyof Draft, v: string) => void; onApply?: () => void }) {
  const low = new Set(d.lowConfidence ?? []);
  const missing = new Set(p.missing);
  const idx = [...new Set(p.documents.flatMap((x) => x.imageIndexes))];
  const foreign = (d.nationality || 'VN') !== 'VN';
  const cls = (k: string) => cn(ui.input, low.has(k) && (missing.has(k as never) && !d[k as keyof Draft] ? 'border-destructive ring-1 ring-destructive' : 'border-warning ring-1 ring-warning'));
  const hint = (k: string) => (low.has(k) ? <span className={cn('ml-1', missing.has(k as never) && !d[k as keyof Draft] ? 'text-destructive' : 'text-warning')}>{missing.has(k as never) && !d[k as keyof Draft] ? 'còn trống' : 'cần đối chiếu'}</span> : null);
  const field = (k: 'fullName' | 'idNumber' | 'nationality' | 'address' | 'visaType' | 'entryPort', extra?: string) => (
    <label key={k} className={cn('block text-xs', extra)}>
      <span className="block">{FIELD_LABEL[k]}{hint(k)}</span>
      <input className={cls(k)} value={(d[k] as string | undefined) ?? ''} maxLength={k === 'nationality' ? 2 : undefined} onChange={(e) => set(k, k === 'nationality' ? e.target.value.toUpperCase() : e.target.value)} />
    </label>
  );
  return (
    <section className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[10rem_1fr]">
      <div className="space-y-2">
        {idx.map((i) => pics[i] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={pics[i].url} alt={`Ảnh ${i + 1}`} className="w-full rounded-md border object-contain" />
        ))}
        <p className="text-xs text-muted-foreground">{p.documents.map((x) => ID_DOC_KIND_LABEL[x.documentType]).join(' + ')}{p.documents.some((x) => x.mrzVerified) ? ', đã khớp MRZ' : ''}</p>
        <p className="text-xs text-muted-foreground">Độ tin cậy {Math.round(p.confidenceScore * 100)}%</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {field('fullName', 'sm:col-span-2')}
        {field('idNumber')}
        <label className="block text-xs">
          <span className="block">Loại giấy tờ</span>
          <select className={ui.input} value={d.idType} onChange={(e) => set('idType', e.target.value)}><option value="CCCD">CCCD/Định danh</option><option value="PASSPORT">Hộ chiếu</option><option value="OTHER">Khác</option></select>
        </label>
        <label className="block text-xs">
          <span className="block">{FIELD_LABEL.dateOfBirth}{hint('dateOfBirth')}</span>
          <div className="mt-1"><DateInput className={cls('dateOfBirth')} value={d.dateOfBirth ?? ''} onChange={(e) => set('dateOfBirth', e.target.value)} /></div>
        </label>
        <label className="block text-xs">
          <span className="block">{FIELD_LABEL.gender}{hint('gender')}</span>
          <select className={cls('gender')} value={d.gender ?? ''} onChange={(e) => set('gender', e.target.value)}><option value="">—</option><option value="MALE">Nam</option><option value="FEMALE">Nữ</option><option value="OTHER">Khác</option></select>
        </label>
        {field('nationality')}
        {foreign ? (
          <>
            {field('visaType')}
            <label className="block text-xs">
              <span className="block">{FIELD_LABEL.entryDate}{hint('entryDate')}</span>
              <div className="mt-1"><DateInput className={cls('entryDate')} value={d.entryDate ?? ''} onChange={(e) => set('entryDate', e.target.value)} /></div>
            </label>
            {field('entryPort')}
          </>
        ) : (
          field('address', 'sm:col-span-2')
        )}
        {p.warnings.map((w) => <p key={w} className="text-xs text-warning sm:col-span-2">{w}</p>)}
        {onApply && (
          <div className="sm:col-span-2">
            <button type="button" className={ui.primary} onClick={onApply}>Điền người này</button>
          </div>
        )}
      </div>
    </section>
  );
}

/** Chụp ảnh giấy tờ từ webcam / camera máy tính bảng (không quét liên tục, chỉ chụp khi bấm) */
function WebcamShot({ onShot, onClose }: { onShot: (b: Blob) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (stop || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        setReady(true);
      } catch {
        setErr('Không mở được camera. Cho phép trình duyệt dùng camera, hoặc chọn ảnh có sẵn.');
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  const shot = () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob((b) => b && onShot(b), 'image/jpeg', 0.9);
  };
  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg bg-black"><video ref={video} playsInline muted className="aspect-video w-full object-cover" /></div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      <div className="flex justify-center gap-2">
        <GuardButton type="button" className={ui.primary} missing={[!ready]} onClick={shot}><Camera className="mr-1.5 size-4" aria-hidden />Chụp</GuardButton>
        <button type="button" className={ui.ghost} onClick={onClose}>Xong</button>
      </div>
    </div>
  );
}
