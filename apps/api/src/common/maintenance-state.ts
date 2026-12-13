import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { fmtDateTime } from '@lc/shared';
import { PrismaService } from '../prisma/prisma.service';

export type ActiveMaintenance = { id: string; startsAt: Date; endsAt: Date; message: string };

/**
 * Phase 145: cửa sổ bảo trì đang diễn ra (bảng maintenance_windows), nhớ đệm vài giây cho mỗi tiến trình.
 * AuthGuard dùng để trả 503 MAINTENANCE_READ_ONLY cho thao tác ghi; xem (GET) vẫn chạy.
 */
@Injectable()
export class MaintenanceState {
  private cache: { at: number; v: ActiveMaintenance | null } | null = null;
  private readonly ttl = Number(process.env.MAINTENANCE_CACHE_MS ?? 5000);

  constructor(private readonly prisma: PrismaService) {}

  async active(): Promise<ActiveMaintenance | null> {
    const now = Date.now();
    if (this.cache && now - this.cache.at < this.ttl && (!this.cache.v || this.cache.v.endsAt.getTime() > now)) return this.cache.v;
    const d = new Date(now);
    const v = await this.prisma.maintenanceWindow
      .findFirst({ where: { startsAt: { lte: d }, endsAt: { gt: d }, endedAt: null, cancelledAt: null }, orderBy: { startsAt: 'asc' }, select: { id: true, startsAt: true, endsAt: true, message: true } })
      .catch(() => null);
    this.cache = { at: now, v };
    return v;
  }

  invalidate() {
    this.cache = null;
  }

  static error(m: ActiveMaintenance): HttpException {
    return new HttpException(
      { statusCode: 503, code: 'MAINTENANCE_READ_ONLY', endsAt: m.endsAt.toISOString(), message: `Hệ thống đang bảo trì đến ${fmtDateTime(m.endsAt)}: chỉ xem được, chưa lưu thay đổi được. ${m.message}` },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
