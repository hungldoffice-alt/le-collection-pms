import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type ActiveLockdown = { id: string; reason: string; startedAt: Date; startedBy: string };

/**
 * Phase 76: trạng thái khoá khẩn cấp, đọc từ bảng system_lockdowns, nhớ đệm vài giây (mỗi tiến trình API / worker tự đọc lại).
 * Dùng chung cho AuthGuard, đăng nhập, hàng đợi webhook ra ngoài.
 */
@Injectable()
export class LockdownState {
  private cache: { at: number; v: ActiveLockdown | null } | null = null;
  private readonly ttl = Number(process.env.LOCKDOWN_CACHE_MS ?? 5000);

  constructor(private readonly prisma: PrismaService) {}

  async active(): Promise<ActiveLockdown | null> {
    if (this.cache && Date.now() - this.cache.at < this.ttl) return this.cache.v;
    const v = await this.prisma.systemLockdown.findFirst({ where: { endedAt: null }, select: { id: true, reason: true, startedAt: true, startedBy: true } }).catch(() => null);
    this.cache = { at: Date.now(), v };
    return v;
  }

  invalidate() {
    this.cache = null;
  }

  static error(): HttpException {
    return new HttpException({ statusCode: 503, code: 'SYSTEM_LOCKDOWN', message: 'Hệ thống đang khoá khẩn cấp do sự cố an ninh. Chỉ quản trị hệ thống được đăng nhập. Liên hệ CNTT.' }, HttpStatus.SERVICE_UNAVAILABLE);
  }
}
