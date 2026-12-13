import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { promises as fs } from 'node:fs';
import { Role } from '@lc/db';
import { DR_TARGET, replicaLagStatus } from '@lc/shared';
import { Allow, Perm, Public } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { ShutdownService } from '../common/shutdown.service';
import { mediaRoot } from '../media/media-storage';

const VERSION = process.env.APP_VERSION ?? process.env.GIT_SHA ?? '0.1.0';
const num = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && v > 0 ? v : d;
};

async function timed<T>(fn: () => Promise<T>, ms = 2000): Promise<{ ok: boolean; ms: number; error?: string; value?: T }> {
  const t = Date.now();
  try {
    const value = (await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])) as T;
    return { ok: true, ms: Date.now() - t, value };
  } catch (e) {
    return { ok: false, ms: Date.now() - t, error: (e as Error).message.slice(0, 120) };
  }
}

/** Phase 81: tỉ lệ ổ đĩa đã dùng của thư mục (statfs). null nếu hệ điều hành không hỗ trợ. */
export async function diskUsage(dir: string, name = 'app'): Promise<{ name: string; usedPct: number; freeMb: number } | null> {
  try {
    const st = await fs.statfs(dir);
    const total = Number(st.blocks) * Number(st.bsize);
    const free = Number(st.bavail) * Number(st.bsize);
    if (!total) return null;
    return { name, usedPct: Math.round(((total - free) / total) * 1000) / 10, freeMb: Math.round(free / 1048576) };
  } catch {
    return null;
  }
}

/**
 * Kiểm tra sống cho Docker/giám sát: CSDL (SELECT 1 + số kết nối), Redis (PING), bộ nhớ tiến trình, ổ đĩa, thời gian chạy, phiên bản.
 * Phase 81: trả 503 khi ổ đĩa vượt HEALTH_DISK_MAX_PCT (mặc định 90%), CSDL/Redis chậm hơn HEALTH_DB_MAX_MS / HEALTH_REDIS_MAX_MS,
 * hoặc số kết nối CSDL vượt HEALTH_DB_CONN_MAX_PCT của max_connections. Không trả dữ liệu nghiệp vụ.
 */
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get('health')
  async health(@Res({ passthrough: true }) res: Response) {
    const [db, redis, conn] = await Promise.all([
      timed(() => this.prisma.$queryRaw`SELECT 1`),
      timed(() => this.redis.client.ping()),
      timed(() =>
        this.prisma.$queryRaw<{ used: number; max: number }[]>`
          SELECT (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS used,
                 current_setting('max_connections')::int AS max`,
      ),
    ]);
    // Chỉ trả tên vùng (app / media), không lộ đường dẫn máy chủ
    const disks = (await Promise.all([diskUsage(process.cwd(), 'app'), diskUsage(mediaRoot(), 'media')])).filter((d): d is NonNullable<typeof d> => !!d);
    const m = process.memoryUsage();
    const memory = { rssMb: Math.round(m.rss / 1048576), heapUsedMb: Math.round(m.heapUsed / 1048576), heapTotalMb: Math.round(m.heapTotal / 1048576) };
    const row = conn.value?.[0];
    const pool = row ? { used: row.used, max: row.max, usedPct: Math.round((row.used / Math.max(1, row.max)) * 1000) / 10, appPool: num('DB_POOL_SIZE', 0) || null } : null;

    const limits = { diskPct: num('HEALTH_DISK_MAX_PCT', 90), dbMs: num('HEALTH_DB_MAX_MS', 1000), redisMs: num('HEALTH_REDIS_MAX_MS', 500), connPct: num('HEALTH_DB_CONN_MAX_PCT', 90) };
    const alerts: string[] = [];
    if (db.ok && db.ms > limits.dbMs) alerts.push('DB_SLOW');
    if (redis.ok && redis.ms > limits.redisMs) alerts.push('REDIS_SLOW');
    if (disks.some((d) => d.usedPct > limits.diskPct)) alerts.push('DISK_FULL');
    if (pool && pool.usedPct > limits.connPct) alerts.push('DB_CONNECTIONS');
    const draining = ShutdownService.draining;
    const ok = db.ok && redis.ok && !draining && alerts.length === 0;
    if (!ok) res.status(503);
    const strip = <T extends { value?: unknown }>(x: T) => ({ ...x, value: undefined });
    return {
      status: draining ? 'draining' : ok ? 'ok' : 'degraded',
      version: VERSION,
      uptimeSec: Math.round(process.uptime()),
      time: new Date().toISOString(),
      alerts,
      // Phase 179: số lần đã dùng đường dự phòng khi Redis lỗi (đếm tần suất trong bộ nhớ, khoá tác vụ nền trong CSDL)
      checks: { db: strip(db), redis: { ...strip(redis), fallbacks: this.redis.fallbacks, lastErrorAt: this.redis.lastError?.at ?? null }, pool, memory, disks },
    };
  }

  /**
   * Phase 108: tình trạng bản sao CSDL ở vùng dự phòng (streaming replication). Trên máy chính: các bản sao đang nối và độ trễ
   * so với RPO (DR_RPO_MINUTES, mặc định 5 phút). Trên máy dự phòng (đang ở chế độ standby): thời điểm giao dịch cuối đã áp.
   * Không có bản sao thì configured = false (chưa dựng vùng dự phòng).
   */
  @Allow([Role.ADMIN], 'any')
  @Perm('SYS.SECURITY')
  @Get('health/replication')
  async replication() {
    const rpo = num('DR_RPO_MINUTES', DR_TARGET.rpoMinutes);
    const [{ standby }] = await this.prisma.$queryRaw<{ standby: boolean }[]>`SELECT pg_is_in_recovery() AS standby`;
    if (standby) {
      const [r] = await this.prisma.$queryRaw<{ lag: number | null; last: Date | null }[]>`
        SELECT EXTRACT(EPOCH FROM now() - pg_last_xact_replay_timestamp())::float8 AS lag, pg_last_xact_replay_timestamp() AS last`;
      return { role: 'standby', configured: true, rpoMinutes: rpo, rtoMinutes: DR_TARGET.rtoMinutes, lastReplayAt: r?.last ?? null, lagSeconds: r?.lag ?? null, status: replicaLagStatus(r?.lag ?? null, rpo) };
    }
    const reps = await this.prisma.$queryRaw<{ application_name: string; client_addr: string | null; state: string; sync_state: string; replay_lag: number | null; slot_name: string | null }[]>`
      SELECT a.application_name, a.client_addr::text, a.state, a.sync_state, EXTRACT(EPOCH FROM a.replay_lag)::float8 AS replay_lag, s.slot_name
      FROM pg_stat_replication a LEFT JOIN pg_replication_slots s ON s.active_pid = a.pid`;
    const slots = await this.prisma.$queryRaw<{ slot_name: string; active: boolean; retained_mb: number }[]>`
      SELECT slot_name, active, (pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) / 1048576)::float8 AS retained_mb FROM pg_replication_slots WHERE slot_type = 'physical'`;
    const replicas = reps.map((r) => ({ name: r.application_name, addr: r.client_addr, state: r.state, sync: r.sync_state, slot: r.slot_name, lagSeconds: r.replay_lag ?? 0, status: replicaLagStatus(r.replay_lag ?? 0, rpo) }));
    const worst = replicas.some((r) => r.status === 'BREACH') ? 'BREACH' : replicas.some((r) => r.status === 'WARN') ? 'WARN' : replicas.length ? 'OK' : slots.length ? 'BREACH' : 'UNKNOWN';
    return { role: 'primary', configured: replicas.length > 0 || slots.length > 0, rpoMinutes: rpo, rtoMinutes: DR_TARGET.rtoMinutes, replicas, slots, status: worst };
  }
}
