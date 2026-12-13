'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, Flashlight, ImageUp, ZoomIn } from 'lucide-react';
import { betterScan, coverCrop, ID_DOC_FRAMES, type IdDocFrame, type ScannedId } from '@lc/shared';
import { cropCanvas, decodeQr, mrzCanvas, readMrzText, releaseOcr, rotateCanvas, warmOcr, type Rect } from '@/lib/id-scan-engine';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type OnText = (t: string) => ScannedId | null;
type Props = { onText: OnText; setStatus: (s: string) => void; onLocalFail?: (file?: Blob) => void };

/** Đọc bằng camera cần trang chạy https (hoặc localhost): trên http trình duyệt không cho mở camera trực tiếp */
const liveCameraOk = () => typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

const HINT: Record<IdDocFrame, string> = {
  CARD: 'Đặt thẻ vừa khung: mặt có mã QR (CCCD gắn chip, thẻ căn cước) hoặc mặt sau có 3 dòng chữ <<<. Cách 15–20 cm, đủ sáng, không loá.',
  PASSPORT: 'Đặt trang có ảnh vừa khung, 2 dòng chữ <<< nằm trong vạch dưới. Giữ yên, đủ sáng, không loá.',
};

/** Góc trên bên phải của khung thẻ (mã QR mặt trước CCCD), phóng to riêng để mã nhỏ vẫn đủ điểm ảnh */
const qrCorner = (r: Rect): Rect => ({ x: r.x + r.width * 0.45, y: r.y, width: r.width * 0.55, height: r.height * 0.7 });
const band = (r: Rect, frac: number): Rect => ({ x: r.x, y: r.y + r.height * (1 - frac), width: r.width, height: r.height * frac });

function DocToggle({ doc, setDoc }: { doc: IdDocFrame; setDoc: (d: IdDocFrame) => void }) {
  return (
    <div className="flex gap-1 rounded-lg border p-1 text-sm" role="radiogroup" aria-label="Loại giấy tờ">
      {(Object.keys(ID_DOC_FRAMES) as IdDocFrame[]).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={doc === k} onClick={() => setDoc(k)} className={cn('h-10 flex-1 rounded-md sm:h-8', doc === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}>
          {ID_DOC_FRAMES[k].label}
        </button>
      ))}
    </div>
  );
}

/**
 * Quét bằng camera: khung ngắm đúng tỉ lệ thẻ CCCD (85,6 × 54 mm) hoặc trang hộ chiếu (125 × 88 mm). Chỉ vùng trong khung
 * được cắt ra ở độ phân giải gốc của camera rồi mới đọc (không thu nhỏ cả khung hình như trước, mã QR nhỏ không bị nhoè).
 * Mã QR dò liên tục; chữ MRZ đọc nền, nhận khi đủ số kiểm tra, sai thì đọc tiếp khung hình sau.
 */
export function CameraScan(props: Props) {
  const [live] = useState(liveCameraOk);
  if (!live) {
    return (
      <div className="space-y-2">
        <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          Trang đang mở bằng <b>http</b> (không có ổ khoá) nên trình duyệt chặn camera trực tiếp. Bấm <b>Chụp giấy tờ</b> để mở camera của máy, chụp xong đọc ngay; ảnh chỉ dùng để đọc, không lưu lại.
        </p>
        <PhotoScan {...props} />
      </div>
    );
  }
  return <LiveCamera {...props} />;
}

type TrackCaps = { torch?: boolean; zoom?: { min: number; max: number }; focusMode?: string[] };

function LiveCamera({ onText, setStatus, onLocalFail }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [doc, setDoc] = useState<IdDocFrame>('CARD');
  const docRef = useRef<IdDocFrame>('CARD');
  const cb = useRef({ onText, setStatus, onLocalFail });
  cb.current = { onText, setStatus, onLocalFail };
  const [caps, setCaps] = useState<TrackCaps>({});
  const [torch, setTorch] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    docRef.current = doc;
    cb.current.setStatus(HINT[doc]);
  }, [doc]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stop = false;
    let n = 0;
    let ocrBusy = false;
    let attempts = 0;
    let best: ScannedId | null = null;
    let bestRaw = '';
    let bestDoc: IdDocFrame = docRef.current;
    const started = Date.now();
    let failTold = false;
    const done = (raw: string) => {
      stop = true;
      cb.current.onText(raw);
    };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
        if (stop || !video.current) return;
        const t = stream.getVideoTracks()[0];
        track.current = t;
        const c = (t.getCapabilities?.() ?? {}) as TrackCaps;
        setCaps(c);
        // tự lấy nét liên tục nếu máy hỗ trợ (giấy tờ để gần, máy hay lấy nét ra nền phía sau)
        if (c.focusMode?.includes('continuous')) await t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
        video.current.srcObject = stream;
        await video.current.play();
        setReady(true);
        warmOcr();
        const tick = async () => {
          const v = video.current, b = box.current, g = guide.current;
          if (stop) return;
          if (v && b && g && v.videoWidth) {
            const br = b.getBoundingClientRect();
            const gr = g.getBoundingClientRect();
            const crop = coverCrop({ width: v.videoWidth, height: v.videoHeight }, { width: br.width, height: br.height }, { x: gr.left - br.left, y: gr.top - br.top, width: gr.width, height: gr.height });
            const d = docRef.current;
            if (d !== bestDoc) {
              best = null;
              attempts = 0;
              bestDoc = d;
            }
            n++;
            // mã QR: cả khung và góc trên phải (phóng to) xen kẽ; hộ chiếu hiếm khi có QR nên dò thưa hơn
            if (d === 'CARD' || n % 4 === 0) {
              const qr = await decodeQr(cropCanvas(v, n % 2 ? crop : qrCorner(crop), 1400, 2)).catch(() => null);
              if (stop) return;
              if (qr && cb.current.onText(qr)) return done(qr);
            }
            // chữ MRZ: mỗi lúc một lần đọc, chạy nền; thẻ thì thỉnh thoảng thử mặt sau (3 dòng)
            if (!ocrBusy && (d === 'PASSPORT' || n % 6 === 0)) {
              ocrBusy = true;
              const mc = mrzCanvas(v, band(crop, ID_DOC_FRAMES[d].mrzBand), { binarized: attempts % 3 !== 2 });
              readMrzText(mc)
                .then(({ raw, scan }) => {
                  if (stop || d !== docRef.current) return;
                  attempts++;
                  const nb = betterScan(best, scan);
                  if (nb !== best) {
                    best = nb;
                    bestRaw = raw;
                  }
                  if (best?.checksOk || (best && attempts >= 8)) return done(bestRaw);
                  if (d === 'PASSPORT') cb.current.setStatus(best ? `Đã thấy chữ, đang đọc lại cho khớp số kiểm tra (lần ${attempts})…` : `${HINT.PASSPORT} (đang đọc lần ${attempts})`);
                })
                .catch(() => cb.current.setStatus('Không tải được bộ đọc chữ từ máy chủ PMS. Dùng máy đọc hộ chiếu, ảnh chụp hoặc nhập tay.'))
                .finally(() => {
                  ocrBusy = false;
                });
            }
            if (!failTold && Date.now() - started > 25_000) {
              failTold = true;
              cb.current.onLocalFail?.();
            }
          }
          timer = window.setTimeout(tick, 200);
        };
        tick();
      } catch {
        cb.current.setStatus('Không mở được camera. Cho phép trình duyệt dùng camera (biểu tượng ổ khoá cạnh địa chỉ trang), hoặc dùng Ảnh chụp.');
      }
    })();
    return () => {
      stop = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      track.current = null;
      void releaseOcr();
    };
  }, []);

  const setTrack = (c: MediaTrackConstraintSet) => track.current?.applyConstraints({ advanced: [c] }).catch(() => undefined);
  const f = ID_DOC_FRAMES[doc];
  return (
    <div className="space-y-2">
      <DocToggle doc={doc} setDoc={setDoc} />
      <div ref={box} className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
        <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
        <div ref={guide} className="pointer-events-none absolute left-1/2 top-1/2 w-[86%] -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" style={{ aspectRatio: String(f.aspect) }} aria-hidden>
          <div className="absolute inset-x-2 bottom-1 flex items-start justify-center border-t-2 border-dashed border-white/80" style={{ height: `${f.mrzBand * 100}%` }}>
            <span className="mt-0.5 rounded bg-black/50 px-1.5 text-[11px] text-white">{doc === 'PASSPORT' ? '2 dòng chữ <<<' : 'mặt sau: 3 dòng chữ <<<'}</span>
          </div>
          {doc === 'CARD' && <span className="absolute right-2 top-2 rounded bg-black/50 px-1.5 text-[11px] text-white">mã QR</span>}
        </div>
        {ready && (caps.torch || caps.zoom) && (
          <div className="absolute right-2 top-2 flex gap-1">
            {caps.torch && (
              <button type="button" aria-pressed={torch} aria-label="Đèn" className={cn('grid size-10 place-items-center rounded-full', torch ? 'bg-white text-black' : 'bg-black/60 text-white')} onClick={() => { setTorch(!torch); void setTrack({ torch: !torch } as MediaTrackConstraintSet); }}>
                <Flashlight className="size-5" aria-hidden />
              </button>
            )}
            {caps.zoom && caps.zoom.max > caps.zoom.min && (
              <button type="button" aria-pressed={zoomed} aria-label="Phóng to" className={cn('grid size-10 place-items-center rounded-full', zoomed ? 'bg-white text-black' : 'bg-black/60 text-white')} onClick={() => { const z = !zoomed; setZoomed(z); void setTrack({ zoom: z ? Math.min(caps.zoom!.max, Math.max(caps.zoom!.min, 2)) : caps.zoom!.min } as MediaTrackConstraintSet); }}>
                <ZoomIn className="size-5" aria-hidden />
              </button>
            )}
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Máy không đọc được nếu là CCCD không gắn chip (không có mã QR): nhập tay.</p>
    </div>
  );
}

async function loadImage(file: File): Promise<{ src: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { src: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    // Safari cũ không nhận tham số imageOrientation: dùng thẻ img (tự xoay theo EXIF)
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    return { src: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  }
}

/**
 * Đọc một ảnh chụp: mã QR trên cả ảnh rồi từng góc (phóng to), sau đó chữ MRZ ở phần dưới và cả trang,
 * xoay ảnh nếu chụp dọc mà giấy tờ nằm ngang. Trả nội dung đọc được (đưa vào onText) hoặc null.
 */
async function scanPhoto(file: File, onText: OnText, progress: (s: string) => void): Promise<boolean> {
  const im = await loadImage(file);
  try {
    const W = im.width, H = im.height;
    const regions: Rect[] = [
      { x: 0, y: 0, width: W, height: H },
      { x: W * 0.4, y: 0, width: W * 0.6, height: H * 0.65 },
      { x: 0, y: 0, width: W * 0.6, height: H * 0.65 },
      { x: W * 0.4, y: H * 0.35, width: W * 0.6, height: H * 0.65 },
      { x: 0, y: H * 0.35, width: W * 0.6, height: H * 0.65 },
    ];
    progress('Đang tìm mã QR…');
    for (const [i, r] of regions.entries()) {
      const qr = await decodeQr(cropCanvas(im.src, r, i === 0 ? 2000 : 1600, 2), true);
      if (qr && onText(qr)) return true;
    }
    const base = cropCanvas(im.src, { x: 0, y: 0, width: W, height: H }, 2400);
    const turns: (0 | 90 | 180 | 270)[] = H > W * 1.15 ? [0, 90, 270] : [0, 180];
    let best: ScannedId | null = null;
    let bestRaw = '';
    let k = 0;
    const total = turns.length * 2;
    for (const deg of turns) {
      const rc = rotateCanvas(base, deg);
      for (const whole of [false, true]) {
        progress(`Đang đọc chữ trên giấy tờ (${++k}/${total})…`);
        const r: Rect = whole ? { x: 0, y: 0, width: rc.width, height: rc.height } : band({ x: 0, y: 0, width: rc.width, height: rc.height }, 0.55);
        const { raw, scan } = await readMrzText(mrzCanvas(rc, r, { maxEdge: whole ? 1800 : 2000, whole }), !whole);
        const nb = betterScan(best, scan);
        if (nb !== best) {
          best = nb;
          bestRaw = raw;
        }
        if (best?.checksOk) return !!onText(bestRaw);
      }
    }
    return best ? !!onText(bestRaw) : false;
  } finally {
    im.close();
  }
}

/** Ảnh chụp: chụp bằng camera của máy (không qua thư viện ảnh) hoặc chọn ảnh có sẵn (khách gửi qua Zalo…) */
export function PhotoScan({ onText, setStatus, onLocalFail }: { onText: OnText; setStatus: (s: string) => void; onLocalFail?: (file: File) => void }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => () => void releaseOcr(), []);
  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setBusy(true);
    try {
      if (!(await scanPhoto(file, onText, setStatus))) {
        setStatus('Không thấy mã QR CCCD hay chữ MRZ hộ chiếu trong ảnh. Chụp thẳng, giấy tờ chiếm gần hết ảnh, rõ nét, đủ sáng, không loá rồi thử lại.');
        onLocalFail?.(file);
      }
    } catch {
      setStatus('Không đọc được ảnh (định dạng lạ hoặc thiếu bộ đọc trên máy chủ). Thử ảnh khác hoặc nhập tay.');
      onLocalFail?.(file);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cn('space-y-2', busy && 'pointer-events-none opacity-60')}>
      <div className="grid grid-cols-2 gap-2">
        <label className={cn(ui.primary, 'cursor-pointer gap-1.5')}>
          <Camera className="size-4" aria-hidden />
          {busy ? 'Đang đọc…' : 'Chụp giấy tờ'}
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy} onChange={(e) => pick(e.currentTarget)} />
        </label>
        <label className={cn(ui.ghost, 'cursor-pointer gap-1.5')}>
          <ImageUp className="size-4" aria-hidden />
          Chọn ảnh có sẵn
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => pick(e.currentTarget)} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">Chụp thẳng, giấy tờ chiếm gần hết ảnh. CCCD: mặt có mã QR (hoặc mặt sau có 3 dòng chữ &lt;&lt;&lt;). Hộ chiếu: trang có ảnh, thấy rõ 2 dòng chữ &lt;&lt;&lt; ở dưới.</p>
    </div>
  );
}
