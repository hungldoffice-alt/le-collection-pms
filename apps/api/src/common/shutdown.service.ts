import { BeforeApplicationShutdown, Injectable, Logger } from '@nestjs/common';

/**
 * Phase 79: tắt máy êm khi cập nhật (rolling / blue-green).
 * Nhận SIGTERM: /api/health trả 503 "draining" để cân bằng tải / Caddy ngừng gửi request mới, chờ SHUTDOWN_DRAIN_MS
 * (mặc định 5 giây) cho request đang chạy xong, rồi Nest đóng HTTP, hàng đợi BullMQ (worker.close chờ việc đang làm),
 * setInterval của tác vụ nền và Prisma (onModuleDestroy). Đóng ứng dụng trong test (không có tín hiệu) thì không chờ.
 */
@Injectable()
export class ShutdownService implements BeforeApplicationShutdown {
  private static flag = false;
  private readonly log = new Logger('Shutdown');

  static get draining() {
    return ShutdownService.flag;
  }

  async beforeApplicationShutdown(signal?: string) {
    if (!signal) return;
    ShutdownService.flag = true;
    const ms = Math.max(0, Math.min(60_000, Number(process.env.SHUTDOWN_DRAIN_MS ?? 5000) || 0));
    this.log.log(`Nhận ${signal}: ngừng nhận việc mới, chờ ${ms} ms cho request đang chạy`);
    if (ms) await new Promise((r) => setTimeout(r, ms));
  }
}
