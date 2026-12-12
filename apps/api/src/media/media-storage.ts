import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import * as jpeg from 'jpeg-js';
import type { MediaMime } from '@lc/shared';

/** Phase 82: thư mục kho ảnh (volume Docker ./media). Không nằm trong CSDL để bản sao lưu CSDL không phình to. */
export const mediaRoot = () => process.env.MEDIA_DIR || path.resolve(process.cwd(), 'media');
export const mediaMaxBytes = () => Math.max(100_000, Number(process.env.MEDIA_MAX_BYTES) || 10 * 1024 * 1024);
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

/** Thu nhỏ ảnh (JPEG / PNG) bằng thư viện JS thuần (không cần libvips): lấy trung bình theo ô, ra JPEG chất lượng 80. WebP / PDF: không tạo. */
export function makeThumbnail(data: Uint8Array, mime: MediaMime): Uint8Array | null {
  let src: { width: number; height: number; data: Uint8Array };
  try {
    if (mime === 'image/jpeg') src = jpeg.decode(Buffer.from(data), { useTArray: true, maxResolutionInMP: 60, maxMemoryUsageInMB: 384 });
    else if (mime === 'image/png') src = PNG.sync.read(Buffer.from(data));
    else return null;
  } catch {
    return null;
  }
  const tw = Math.min(THUMB_W(), src.width);
  const th = Math.max(1, Math.round((src.height * tw) / src.width));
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
          // nền trắng cho ảnh PNG trong suốt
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
  return jpeg.encode({ data: out, width: tw, height: th }, 80).data;
}
