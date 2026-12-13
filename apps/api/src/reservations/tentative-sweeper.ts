import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { runsBackground } from '../common/runtime-role';
import { ReservationsService } from './reservations.service';

/** Quét đặt phòng chờ xác nhận quá hạn giữ chỗ (mỗi TENTATIVE_SWEEP_MS, mặc định 60 giây; 0 = tắt) */
@Injectable()
export class TentativeSweeper implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('TentativeSweeper');
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly reservations: ReservationsService) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.TENTATIVE_SWEEP_MS ?? 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.tick(), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const n = await this.reservations.releaseExpiredTentatives();
      if (n) this.log.log(`Đã xử lý ${n} đặt phòng chờ xác nhận quá hạn`);
    } catch (e) {
      this.log.error(e);
    } finally {
      this.running = false;
    }
  }
}
