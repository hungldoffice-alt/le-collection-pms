'use client';
import { fmtDate } from '@lc/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, ScanLine, Sparkles, X } from 'lucide-react';
import { parseIdText, type ScannedId } from '@lc/shared';
import { aiStatus } from '@/app/ai/actions';
import type { AiStatus } from '@/app/ai/types';
import { AiIdScan } from '@/components/pms/ai-id-scan';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type Mode = 'device' | 'camera' | 'photo' | 'ai';
const dmy = (iso?: string) => (iso ? fmtDate(iso) : '—');
const SEX: Record<string, string> = { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' };

/** Đọc mã QR trong khung ảnh (jsQR chạy trên máy, không gửi ảnh đi đâu) */
async function readQr(img: ImageData): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
}

/** Nhận dạng chữ MRZ ở phần dưới ảnh. Bộ nhận dạng chạy trong trình duyệt; lần đầu tải dữ liệu chữ (khoảng 10 MB) rồi trình duyệt giữ lại. */
async function readMrz(canvas: HTMLCanvasElement): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    await worker.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<' });
    // MRZ nằm ở 1/3 dưới trang hộ chiếu
    const h = Math.round(canvas.height * 0.4);
    const crop = document.createElement('canvas');
    crop.width = canvas.width;
    crop.height = h;
    crop.getContext('2d')!.drawImage(canvas, 0, canvas.height - h, canvas.width, h, 0, 0, canvas.width, h);
    const full = await worker.recognize(crop);
    if (parseIdText(full.data.text)) return full.data.text;
    return (await worker.recognize(canvas)).data.text;
  } finally {
    await worker.terminate();
  }
}

function frame(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  return { c, img: ctx.getImageData(0, 0, w, h) };
}

/**
 * Quét giấy tờ cho khai báo lưu trú: CCCD (mã QR) và hộ chiếu (MRZ).
 * Ba cách: súng quét 2D / máy đọc hộ chiếu cắm USB (gõ như bàn phím vào ô), camera, hoặc ảnh chụp.
 * Chỉ lấy các trường thông tin để điền form, không lưu và không gửi ảnh giấy tờ.
 * Bộ AI (13/12/2026): cơ sở bật "Đọc giấy tờ bằng AI" thì có thêm thẻ AI, dùng khi máy không đọc được mã QR / MRZ
 * (ảnh chụp không đọc được thì có nút chuyển thẳng ảnh đó sang AI); khách phải đồng ý, ảnh không lưu.
 */
export function IdScanButton({ onResult, label = 'Quét giấy tờ', className, propertyId }: { onResult: (r: ScannedId) => void; label?: string; className?: string; propertyId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={cn(ui.small, 'inline-flex items-center gap-1.5', className)} onClick={() => setOpen(true)}>
        <ScanLine className="size-4" aria-hidden />
        {label}
      </button>
      {open && <IdScanDialog propertyId={propertyId} onClose={() => setOpen(false)} onResult={(r) => { onResult(r); setOpen(false); }} />}
    </>
  );
}

function IdScanDialog({ onClose, onResult, propertyId }: { onClose: () => void; onResult: (r: ScannedId) => void; propertyId?: string }) {
  const [mode, setMode] = useState<Mode>('device');
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [aiSeed, setAiSeed] = useState<{ files: Blob[]; tried: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    aiStatus(propertyId).then((s) => live && setAi(s?.ocr.available ? s : null)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [propertyId]);
  // Máy không đọc được: mời chuyển sang AI (nếu cơ sở bật), mang theo ảnh vừa chụp
  const localFail = useCallback((file?: Blob) => setAiSeed({ files: file ? [file] : [], tried: true }), []);
  const toAi = () => {
    setMode('ai');
    setStatus('');
  };
  const [text, setText] = useState('');
  const [res, setRes] = useState<ScannedId | null>(null);
  const [status, setStatus] = useState('');
  const take = useCallback((raw: string) => {
    const r = parseIdText(raw);
    if (r) {
      setRes(r);
      setStatus('');
    }
    return r;
  }, []);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn(mode === 'ai' ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>Quét giấy tờ</DialogTitle>
          <DialogDescription>CCCD: quét mã QR mặt trước. Hộ chiếu: đọc 2 dòng chữ cuối trang thông tin (MRZ). Ảnh giấy tờ không được lưu.</DialogDescription>
        </DialogHeader>
        {!res ? (
          <>
            <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm" role="tablist">
              {([['device', 'Máy quét', ScanLine], ['camera', 'Camera', Camera], ['photo', 'Ảnh chụp', ImageUp], ...(ai ? ([['ai', 'AI đọc', Sparkles]] as const) : [])] as const).map(([k, l, Icon]) => (
                <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setStatus(''); }} className={cn('flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md sm:h-8', mode === k ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}>
                  <Icon className="size-4" aria-hidden />
                  {l}
                </button>
              ))}
            </div>
            {mode === 'device' && (
              <label className="block text-xs text-muted-foreground">
                Đặt con trỏ vào ô rồi quét bằng súng quét 2D hoặc máy đọc hộ chiếu. Cũng có thể dán nội dung vào đây.
                <textarea
                  autoFocus
                  rows={4}
                  className={cn(ui.input, 'mt-1 h-auto font-mono text-xs')}
                  value={text}
                  onChange={(e) => { setText(e.target.value); if (!take(e.target.value) && e.target.value.trim().length > 40) setStatus('Chưa đọc được. Quét lại hoặc thử camera.'); }}
                  placeholder="079090001234|…|NGUYEN VAN A|…  hoặc  P<KORKIM<<MINJUN<<<…"
                />
              </label>
            )}
            {mode === 'camera' && <CameraScan onText={take} setStatus={setStatus} onLocalFail={() => localFail()} />}
            {mode === 'photo' && <PhotoScan onText={take} setStatus={setStatus} onLocalFail={localFail} />}
            {mode === 'ai' && ai && <AiIdScan propertyId={propertyId ?? ai.propertyId} provider={ai.provider} initial={aiSeed?.files} localTried={!!aiSeed?.tried} multiple={false} onApply={(list) => list[0] && onResult(list[0])} />}
            {status && mode !== 'ai' && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
            {ai && aiSeed && mode !== 'ai' && (
              <button type="button" className={cn(ui.ghost, 'w-full gap-1.5')} onClick={toAi}><Sparkles className="size-4" aria-hidden />{aiSeed.files.length ? 'Đọc ảnh này bằng AI' : 'Chụp và đọc bằng AI'}</button>
            )}
          </>
        ) : (
          <div className="space-y-3">
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 rounded-lg border p-3 text-sm">
              <dt className="text-muted-foreground">Giấy tờ</dt><dd>{res.idType === 'CCCD' ? 'CCCD' : res.idType === 'PASSPORT' ? 'Hộ chiếu' : 'Giấy tờ khác'} <span className="font-mono">{res.idNumber}</span></dd>
              <dt className="text-muted-foreground">Họ và tên</dt><dd className="font-medium">{res.fullName}</dd>
              <dt className="text-muted-foreground">Ngày sinh</dt><dd>{dmy(res.dateOfBirth)}</dd>
              <dt className="text-muted-foreground">Giới tính</dt><dd>{res.gender ? SEX[res.gender] : '—'}</dd>
              <dt className="text-muted-foreground">Quốc tịch</dt><dd>{res.nationality || '—'}</dd>
              {res.address && <><dt className="text-muted-foreground">Thường trú</dt><dd>{res.address}</dd></>}
              {res.expiry && <><dt className="text-muted-foreground">Hết hạn</dt><dd>{dmy(res.expiry)}</dd></>}
            </dl>
            {res.warnings.map((w) => <p key={w} className="text-sm text-warning">{w}</p>)}
            {res.source === 'MRZ' && <p className="text-xs text-muted-foreground">Thị thực, ngày nhập cảnh, cửa khẩu không có trong MRZ: nhập tay sau khi điền.</p>}
          </div>
        )}
        {mode !== 'ai' && <DialogFooter>
          {res && <button type="button" className={ui.ghost} onClick={() => { setRes(null); setText(''); }}>Quét lại</button>}
          <button type="button" className={ui.primary} disabled={!res} onClick={() => res && onResult(res)}>Điền vào</button>
        </DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

function CameraScan({ onText, setStatus, onLocalFail }: { onText: (t: string) => ScannedId | null; setStatus: (s: string) => void; onLocalFail?: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (stop || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        setReady(true);
        setStatus('Đưa mã QR của CCCD vào khung hình. Hộ chiếu: giữ yên trang thông tin rồi bấm "Đọc hộ chiếu".');
        // Tự dò mã QR mỗi 300 ms
        const tick = async () => {
          const v = video.current;
          if (stop || !v || !v.videoWidth) return;
          const scale = Math.min(1, 960 / v.videoWidth);
          const qr = await readQr(frame(v, Math.round(v.videoWidth * scale), Math.round(v.videoHeight * scale)).img);
          if (qr && onText(qr)) return;
          timer = window.setTimeout(tick, 300);
        };
        tick();
      } catch {
        setStatus('Không mở được camera. Cho phép trình duyệt dùng camera, hoặc dùng cách Ảnh chụp.');
      }
    })();
    return () => {
      stop = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onText, setStatus]);
  const mrz = async () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    setBusy(true);
    setStatus('Đang đọc chữ trên hộ chiếu…');
    try {
      const t = await readMrz(frame(v, v.videoWidth, v.videoHeight).c);
      if (!onText(t)) {
        setStatus('Chưa đọc được MRZ. Đưa hộ chiếu gần hơn, đủ sáng, không loá rồi thử lại.');
        onLocalFail?.();
      }
    } catch {
      setStatus('Không tải được bộ nhận dạng chữ (cần internet lần đầu). Dùng máy đọc hộ chiếu hoặc nhập tay.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-lg bg-black">
        <video ref={video} playsInline muted className="aspect-video w-full object-cover" />
        <div className="pointer-events-none absolute inset-x-6 bottom-4 h-1/4 rounded border-2 border-dashed border-white/70" aria-hidden />
      </div>
      <button type="button" className={cn(ui.ghost, 'w-full')} disabled={!ready || busy} onClick={mrz}>{busy ? 'Đang đọc…' : 'Đọc hộ chiếu (MRZ trong khung)'}</button>
    </div>
  );
}

function PhotoScan({ onText, setStatus, onLocalFail }: { onText: (t: string) => ScannedId | null; setStatus: (s: string) => void; onLocalFail?: (file: File) => void }) {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setName(file.name);
    setBusy(true);
    setStatus('Đang đọc ảnh…');
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const { c, img } = frame(bmp, Math.round(bmp.width * scale), Math.round(bmp.height * scale));
      const qr = await readQr(img);
      if (qr && onText(qr)) return;
      if (!onText(await readMrz(c))) {
        setStatus('Không thấy mã QR CCCD hay MRZ hộ chiếu trong ảnh. Chụp thẳng, rõ nét, đủ sáng rồi thử lại.');
        onLocalFail?.(file);
      }
    } catch {
      setStatus('Không đọc được ảnh. Thử ảnh khác hoặc nhập tay.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <label className={cn('flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-4 text-center text-sm text-muted-foreground hover:bg-muted/50', busy && 'opacity-60')}>
      <ImageUp className="size-6" aria-hidden />
      {busy ? 'Đang đọc…' : name || 'Chụp hoặc chọn ảnh mặt trước CCCD / trang thông tin hộ chiếu'}
      <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
      {name && !busy && <span className="inline-flex items-center gap-1 text-xs"><X className="size-3" aria-hidden />Chọn ảnh khác</span>}
    </label>
  );
}
