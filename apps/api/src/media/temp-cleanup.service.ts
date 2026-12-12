import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runsBackground } from '../common/runtime-role';
import { mediaRoot } from './media-storage';

/** Xoá tệp cũ hơn maxAgeMs trong thư mục (không đệ quy, chỉ tệp thường). Trả số tệp đã xoá. */
export async function purgeOlderThan(dir: string, maxAgeMs: number, match: (name: string) => boolean = () => true, now = Date.now()): Promise<number> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return 0;
  }
  let n = 0;
  for (const name of names) {
    if (!match(name)) continue;
    const full = path.join(dir, name);
    try {
      const st = await fs.lstat(full);
      if (!st.isFile() || now - st.mtimeMs < maxAgeMs) continue;
      await fs.unlink(full);
      n++;
    } catch {
      /* tệp đang bị xoá bởi tiến trình khác: bỏ qua */
    }
  }
  return n;
}

/**
 * Phase 81: dọn tệp tạm để ổ đĩa không đầy: tệp tải lên dở (MEDIA_DIR/.tmp) và tệp tạm của PMS trong thư mục tạm hệ thống (lcpms-*).
 * Chạy mỗi giờ (TEMP_CLEANUP_INTERVAL_MS), xoá tệp cũ hơn TEMP_MAX_AGE_HOURS (mặc định 24). Bản dự phòng lễ tân có dịch vụ dọn riêng.
 */
@Injectable()
export class TempCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('TempCleanup');
  private timer?: NodeJS.Timeout;

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.TEMP_CLEANUP_INTERVAL_MS ?? 3600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.purgeTempExports().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async purgeTempExports(now = Date.now()) {
    const maxAge = Math.max(1, Number(process.env.TEMP_MAX_AGE_HOURS) || 24) * 3600_000;
    const media = await purgeOlderThan(path.join(mediaRoot(), '.tmp'), maxAge, () => true, now);
    const sys = await purgeOlderThan(os.tmpdir(), maxAge, (n) => n.startsWith('lcpms-'), now);
    if (media + sys) this.log.log(`Đã xoá ${media + sys} tệp tạm cũ`);
    return { media, system: sys };
  }
}
