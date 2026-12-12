import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { ShutdownService } from '../common/shutdown.service';

const VERSION = process.env.APP_VERSION ?? process.env.GIT_SHA ?? '0.1.0';

async function timed(fn: () => Promise<unknown>, ms = 2000): Promise<{ ok: boolean; ms: number; error?: string }> {
  const t = Date.now();
  try {
    await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
    return { ok: true, ms: Date.now() - t };
  } catch (e) {
    return { ok: false, ms: Date.now() - t, error: (e as Error).message.slice(0, 120) };
  }
}

/** Kiểm tra sống cho Docker/giám sát: CSDL (SELECT 1), Redis (PING), thời gian chạy, phiên bản. Không trả dữ liệu nghiệp vụ. */
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get('health')
  async health(@Res({ passthrough: true }) res: Response) {
    const [db, redis] = await Promise.all([timed(() => this.prisma.$queryRaw`SELECT 1`), timed(() => this.redis.client.ping())]);
    const draining = ShutdownService.draining;
    const ok = db.ok && redis.ok && !draining;
    if (!ok) res.status(503);
    return { status: draining ? 'draining' : ok ? 'ok' : 'degraded', version: VERSION, uptimeSec: Math.round(process.uptime()), time: new Date().toISOString(), checks: { db, redis } };
  }
}
