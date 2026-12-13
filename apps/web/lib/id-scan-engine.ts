/**
 * Bộ đọc giấy tờ chạy trên máy nhân viên (không gửi ảnh đi đâu), dùng chung cho quét camera và ảnh chụp:
 * - Mã QR CCCD: zxing-wasm (ZXing C++, đọc được mã QR nhỏ, dày, hơi nghiêng / mờ mà jsQR bỏ sót), rồi bộ đọc mã có sẵn
 *   của trình duyệt (BarcodeDetector, Chrome Android), cuối cùng jsQR nếu không tải được WASM.
 * - Chữ MRZ hộ chiếu / mặt sau CCCD: tesseract.js, ảnh được phóng to và nhị phân hoá thích ứng trước khi đọc.
 * Tệp WASM, worker, dữ liệu chữ tải từ chính máy chủ PMS (/scan, chép từ node_modules lúc build), không qua CDN.
 */
import { binarize, estimateSkew, parseIdText, toGray, type ScannedId } from '@lc/shared';
import type { Worker as OcrWorker } from 'tesseract.js';

const asset = (p: string) => new URL(`/scan/${p}`, window.location.href).href;

export type Rect = { x: number; y: number; width: number; height: number };

/** Vẽ một vùng của ảnh / khung hình video ra canvas, cạnh dài tối đa `maxEdge` (phóng to tối đa `maxUp` lần nếu vùng nhỏ) */
export function cropCanvas(src: CanvasImageSource, r: Rect, maxEdge: number, maxUp = 1): HTMLCanvasElement {
  const scale = Math.min(maxUp, maxEdge / Math.max(r.width, r.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(r.width * scale));
  c.height = Math.max(1, Math.round(r.height * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, r.x, r.y, r.width, r.height, 0, 0, c.width, c.height);
  return c;
}

/** Xoay canvas 90° / 180° / 270° (ảnh chụp dọc mà trang hộ chiếu nằm ngang: chữ MRZ phải nằm ngang mới đọc được) */
export function rotateCanvas(src: HTMLCanvasElement, deg: 0 | 90 | 180 | 270): HTMLCanvasElement {
  if (deg === 0) return src;
  const c = document.createElement('canvas');
  const swap = deg === 90 || deg === 270;
  c.width = swap ? src.height : src.width;
  c.height = swap ? src.width : src.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

// ---------------------------------------------------------------- mã QR

type ZxingReader = typeof import('zxing-wasm/reader');
let zxingP: Promise<ZxingReader> | null = null;
function zxing(): Promise<ZxingReader> {
  zxingP ??= import('zxing-wasm/reader')
    .then((m) => {
      m.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? asset('zxing_reader.wasm') : prefix + path) } });
      return m;
    })
    .catch((e) => {
      zxingP = null;
      throw e;
    });
  return zxingP;
}

type NativeDetector = { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> };
let nativeP: Promise<NativeDetector | null> | null = null;
function nativeDetector(): Promise<NativeDetector | null> {
  nativeP ??= (async () => {
    const BD = (globalThis as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): NativeDetector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
    if (!BD) return null;
    try {
      return (await BD.getSupportedFormats()).includes('qr_code') ? new BD({ formats: ['qr_code'] }) : null;
    } catch {
      return null;
    }
  })();
  return nativeP;
}

/** Bộ đọc mã của trình duyệt có thể trả chữ UTF-8 bị đọc theo Latin-1 ("Nguyá»…n"): đọc lại cho đúng */
function fixMojibake(s: string): string {
  if (!/[ÃÄÆá»áº]/.test(s)) return s;
  try {
    const bytes = Uint8Array.from([...s].map((ch) => ch.charCodeAt(0) & 0xff));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return s;
  }
}

async function jsqr(c: HTMLCanvasElement): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
}

/** Đọc mã QR trong canvas. `thorough`: thử kỹ hơn (ảnh chụp), chậm hơn; quét camera liên tục thì để false. */
export async function decodeQr(c: HTMLCanvasElement, thorough = false): Promise<string | null> {
  let zxingOk = false;
  try {
    const m = await zxing();
    const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
    const res = await m.readBarcodes(img, { formats: ['QRCode'], tryHarder: true, tryRotate: thorough, tryInvert: false, tryDownscale: true, tryDenoise: thorough, maxNumberOfSymbols: 1, characterSet: 'UTF8', textMode: 'Plain' });
    zxingOk = true;
    const t = res.find((r) => r.isValid && r.text)?.text;
    if (t) return t;
  } catch {
    // không tải được WASM: dùng bộ đọc khác bên dưới
  }
  const nd = await nativeDetector();
  if (nd) {
    try {
      const t = (await nd.detect(c)).find((x) => x.rawValue)?.rawValue;
      if (t) return fixMojibake(t);
    } catch {
      // bỏ qua
    }
  }
  return zxingOk ? null : jsqr(c);
}

// ---------------------------------------------------------------- chữ MRZ

let ocrP: Promise<OcrWorker> | null = null;
function ocr(): Promise<OcrWorker> {
  ocrP ??= (async () => {
    const T = await import('tesseract.js');
    const w = await T.createWorker('eng', T.OEM.LSTM_ONLY, { workerPath: asset('worker.min.js'), corePath: asset('core'), langPath: asset('lang'), gzip: true }, { load_system_dawg: '0', load_freq_dawg: '0' });
    await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<', preserve_interword_spaces: '0' });
    return w;
  })().catch((e) => {
    ocrP = null;
    throw e;
  });
  return ocrP;
}

/** Nạp sẵn bộ đọc chữ (lần đầu khoảng 7 MB từ máy chủ PMS, trình duyệt giữ lại) để lần đọc đầu không phải chờ */
export const warmOcr = () => void ocr().catch(() => undefined);

/** Đóng bộ đọc chữ khi đóng hộp quét (giải phóng bộ nhớ trên điện thoại) */
export async function releaseOcr(): Promise<void> {
  const p = ocrP;
  ocrP = null;
  const w = await p?.catch(() => null);
  await w?.terminate();
}

/** Xoay canvas một góc nhỏ quanh tâm (độ, dương = theo chiều kim đồng hồ), nền trắng */
function rotateSmall(src: HTMLCanvasElement, deg: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

const grayOf = (c: HTMLCanvasElement) => toGray(c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);

/**
 * Chuẩn bị vùng chữ MRZ cho OCR: phóng cho chữ đủ lớn (bề ngang tới `maxEdge`), chỉnh nghiêng (bộ đọc chữ mất ký tự đầu dòng
 * khi dòng chữ chếch), mức xám, nhị phân hoá Sauvola (chữ rõ khi loá / bóng tay, mặt bàn tối không thành mảng đen).
 * `whole`: cả trang (cửa sổ ngưỡng nhỏ hơn theo chiều cao).
 */
export function mrzCanvas(src: CanvasImageSource, r: Rect, opts: { binarized?: boolean; maxEdge?: number; whole?: boolean } = {}): HTMLCanvasElement {
  const { binarized = true, maxEdge = 1500, whole = false } = opts;
  let c = cropCanvas(src, r, maxEdge, 4);
  const small = cropCanvas(c, { x: 0, y: 0, width: c.width, height: c.height }, 800);
  const deg = estimateSkew(binarize(grayOf(small), small.width, small.height, Math.max(15, Math.round(small.height / (whole ? 16 : 8)) | 1)), small.width, small.height);
  if (Math.abs(deg) >= 0.4) c = rotateSmall(c, deg);
  if (!binarized) return c;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const b = binarize(toGray(img.data, c.width, c.height), c.width, c.height, Math.max(15, Math.round(c.height / (whole ? 16 : 8)) | 1));
  for (let i = 0, j = 0; j < b.length; i += 4, j++) img.data[i] = img.data[i + 1] = img.data[i + 2] = b[j];
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Đọc chữ trong canvas đã chuẩn bị; `block`: vùng chỉ có MRZ (đọc theo khối), false: cả trang (tự tìm dòng) */
export async function readMrzText(c: HTMLCanvasElement, block = true): Promise<{ raw: string; scan: ScannedId | null }> {
  const w = await ocr();
  await w.setParameters({ tessedit_pageseg_mode: (block ? '6' : '3') as never });
  const raw = (await w.recognize(c)).data.text;
  const scan = parseIdText(raw);
  return { raw, scan: scan?.source === 'MRZ' ? scan : null };
}
