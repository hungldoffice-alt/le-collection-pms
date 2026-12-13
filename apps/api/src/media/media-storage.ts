import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import * as jpeg from 'jpeg-js';
import type { MediaMime } from '@lc/shared';

/** Phase 82: thư mục kho ảnh (volume Docker ./media). Không nằm trong CSDL để bản sao lưu CSDL không phình to. */
export const mediaRoot = () => process.env.MEDIA_DIR || path.resolve(process.cwd(), 'media');
export const mediaMaxBytes = () => Math.max(100_000, Number(process.env.MEDIA_MAX_BYTES) || 10 * 1024 * 1024);
/** 13/12/2026: video kiểm tra phòng, báo lỗi phòng (30 giây ≈ 5 MB ở bitrate đề nghị; iPhone quay MOV có thể to hơn) */
export const mediaVideoMaxBytes = () => Math.min(200 * 1024 * 1024, Math.max(1024 * 1024, Number(process.env.MEDIA_VIDEO_MAX_BYTES) || 40 * 1024 * 1024));
const THUMB_W = () => Math.min(1200, Math.max(120, Number(process.env.MEDIA_THUMB_WIDTH) || 480));

/** Ghép đường dẫn an toàn: khoá chỉ gồm chữ, số, gạch, chấm, gạch chéo; không ra ngoài thư mục gốc. */
export function mediaPath(key: string): string {
  if (!/^[A-Za-z0-9/_.-]+$/.test(key) || key.includes('..') || key.startsWith('/')) throw new Error('MEDIA_BAD_KEY');
  const root = path.resolve(mediaRoot());
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('MEDIA_BAD_KEY');
  return full;
}

/** Ghi qua tệp tạm .tmp rồi đổi tên: tệp dở dang khi máy tắt giữa chừng không bao giờ được phục vụ (dọn bởi TempCleanupService). */
export async function writeMedia(key: string, data: Uint8Array): Promise<void> {
  const full = mediaPath(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  const tmpDir = path.join(mediaRoot(), '.tmp');
  await fs.mkdir(tmpDir, { recursive: true });
  const tmp = path.join(tmpDir, `${path.basename(key)}.${process.pid}.${Date.now()}`);
  await fs.writeFile(tmp, data, { mode: 0o640 });
  await fs.rename(tmp, full);
}

export const readMedia = (key: string) => fs.readFile(mediaPath(key));

type Rgba = { width: number; height: number; data: Uint8Array };

function decodeImage(data: Uint8Array, mime: string): Rgba | null {
  try {
    if (mime === 'image/jpeg') return jpeg.decode(Buffer.from(data), { useTArray: true, maxResolutionInMP: 60, maxMemoryUsageInMB: 384 });
    if (mime === 'image/png') return PNG.sync.read(Buffer.from(data));
  } catch {
    return null;
  }
  return null;
}

/** Thu nhỏ theo ô (lấy trung bình), nền trắng cho ảnh PNG trong suốt */
function resizeRgba(src: Rgba, tw: number, th: number): Buffer {
  const out = Buffer.alloc(tw * th * 4);
  const sx = src.width / tw;
  const sy = src.height / th;
  for (let y = 0; y < th; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < tw; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy += Math.max(1, Math.floor((y1 - y0) / 4))) {
        for (let xx = x0; xx < x1; xx += Math.max(1, Math.floor((x1 - x0) / 4))) {
          const i = (yy * src.width + xx) * 4;
          const a = src.data[i + 3] / 255;
          r += src.data[i] * a + 255 * (1 - a);
          g += src.data[i + 1] * a + 255 * (1 - a);
          b += src.data[i + 2] * a + 255 * (1 - a);
          n++;
        }
      }
      const o = (y * tw + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Thu nhỏ ảnh (JPEG / PNG) bằng thư viện JS thuần (không cần libvips): lấy trung bình theo ô, ra JPEG chất lượng 80. WebP / PDF: không tạo. */
export function makeThumbnail(data: Uint8Array, mime: MediaMime): Uint8Array | null {
  const src = decodeImage(data, mime);
  if (!src) return null;
  const tw = Math.min(THUMB_W(), src.width);
  const th = Math.max(1, Math.round((src.height * tw) / src.width));
  return jpeg.encode({ data: resizeRgba(src, tw, th), width: tw, height: th }, 80).data;
}

/**
 * Phase 144: nén lại ảnh vận hành cũ: cạnh dài tối đa `width`×`height` đã tính sẵn (fitWithin), JPEG chất lượng `quality`.
 * Trả null nếu không đọc được ảnh.
 */
export function recompressImage(data: Uint8Array, mime: string, fit: (w: number, h: number) => { width: number; height: number }, quality: number): { data: Uint8Array; width: number; height: number } | null {
  const src = decodeImage(data, mime);
  if (!src) return null;
  const t = fit(src.width, src.height);
  const rgba = t.width === src.width && t.height === src.height && mime === 'image/jpeg' ? Buffer.from(src.data) : resizeRgba(src, t.width, t.height);
  return { data: jpeg.encode({ data: rgba, width: t.width, height: t.height }, quality).data, width: t.width, height: t.height };
}

// ---------------------------------------------------------------- Phase 144: kho lạnh

/** Thư mục kho lạnh (ổ chậm / bucket gắn qua rclone mount). Chưa đặt = không chuyển lạnh. */
export const mediaColdRoot = () => process.env.MEDIA_COLD_DIR || '';

/** Đường dẫn trong kho lạnh, cùng khoá như kho nóng */
export function coldPath(key: string): string {
  const rootEnv = mediaColdRoot();
  if (!rootEnv) throw new Error('MEDIA_COLD_DISABLED');
  if (!/^[A-Za-z0-9/_.-]+$/.test(key) || key.includes('..') || key.startsWith('/')) throw new Error('MEDIA_BAD_KEY');
  const root = path.resolve(rootEnv);
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('MEDIA_BAD_KEY');
  return full;
}

/** Đọc tệp theo tầng lưu trữ (HOT: MEDIA_DIR, COLD: MEDIA_COLD_DIR) */
export const readMediaTier = (key: string, tier: string | null | undefined) => (tier === 'COLD' ? fs.readFile(coldPath(key)) : readMedia(key));

/**
 * Chép tệp sang kho lạnh, đọc lại kiểm SHA-256 khớp `sha256` rồi mới trả true. Không xoá bản nóng (nơi gọi xoá sau khi
 * đã ghi tầng COLD vào CSDL, để máy tắt giữa chừng vẫn còn một bản đọc được).
 */
export async function copyToCold(key: string, sha256: string, hash: (b: Uint8Array) => string): Promise<boolean> {
  const data = await readMedia(key);
  if (hash(data) !== sha256) return false;
  const full = coldPath(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  const tmp = `${full}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, data, { mode: 0o640 });
  await fs.rename(tmp, full);
  return hash(await fs.readFile(full)) === sha256;
}

export const removeHot = (key: string) => fs.rm(mediaPath(key), { force: true });
/** Xoá tệp ở kho lạnh (video hết hạn giữ đã chuyển lạnh) */
export const removeCold = (key: string) => fs.rm(coldPath(key), { force: true });
