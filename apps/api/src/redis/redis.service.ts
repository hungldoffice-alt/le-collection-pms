import { randomBytes } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';

/** Phase 179: bộ đếm tần suất trong bộ nhớ tiến trình khi Redis mất kết nối (giới hạn theo từng máy, vẫn chặn được dồn dập) */
class MemoryWindow {
  private readonly m = new Map<string, { n: number; until: number }>();
  bump(key: string, windowSec: number, now = Date.now()): { n: number; ttl: number } {
    if (this.m.size > 20_000) for (const [k, v] of this.m) if (v.until <= now) this.m.delete(k);
    const cur = this.m.get(key);
    const e = cur && cur.until > now ? cur : { n: 0, until: now + windowSec * 1000 };
    e.n++;
    this.m.set(key, e);
    return { n: e.n, ttl: Math.ceil((e.until - now) / 1000) };
  }
  peek(key: string, now = Date.now()) {
    const e = this.m.get(key);
    return e && e.until > now ? { count: e.n, ttl: Math.ceil((e.until - now) / 1000) } : { count: 0, ttl: 0 };
  }
  clear(key: string) {
    this.m.delete(key);
  }
}

/**
 * Kết nối Redis dùng chung: khoá giữ phòng có TTL, giới hạn tần suất, khoá phân tán cho tác vụ nền.
 * Phase 179: Redis mất kết nối thì không làm hỏng nghiệp vụ: đếm tần suất chuyển sang bộ nhớ tiến trình, khoá tác vụ nền chuyển sang
 * khoá thuê trong CSDL (job_leases) để mỗi tác vụ quét vẫn chỉ chạy ở một máy; có Redis lại thì tự dùng Redis.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly log = new Logger('Redis');
  readonly client = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379', { maxRetriesPerRequest: 2, keyPrefix: process.env.REDIS_PREFIX ?? 'lc:' });
  private readonly mem = new MemoryWindow();
  /** số lần đã phải dùng đường dự phòng từ khi khởi động (hiện ở /health) */
  fallbacks = { rateLimit: 0, lock: 0 };
  lastError: { at: string; message: string } | null = null;

  constructor(@Optional() private readonly prisma?: PrismaService) {
    this.client.on('error', (e) => this.log.warn(`Redis: ${e.message}`));
  }

  async onModuleDestroy() {
    await this.client.quit().catch(() => undefined);
  }

  /** Redis đang sẵn sàng nhận lệnh */
  get ready() {
    return this.client.status === 'ready';
  }

  /**
   * Redis đã mất kết nối (đang nối lại / đã đóng): đi thẳng đường dự phòng, không chờ ioredis thử lại từng lệnh
   * (mỗi lệnh có thể chờ vài giây, làm chậm đăng nhập, giữ phòng). Lúc mới khởi động (đang kết nối) vẫn gửi lệnh bình thường.
   */
  private get down() {
    return this.client.status === 'reconnecting' || this.client.status === 'end' || this.client.status === 'close';
  }

  private degrade(kind: 'rateLimit' | 'lock', e: unknown) {
    this.fallbacks[kind]++;
    const message = e instanceof Error ? e.message : String(e);
    if (!this.lastError || Date.now() - Date.parse(this.lastError.at) > 60_000) this.log.warn(`Redis lỗi, dùng đường dự phòng (${kind}): ${message}`);
    this.lastError = { at: new Date().toISOString(), message };
  }

  /** Đếm số lần trong cửa sổ thời gian; trả true nếu còn trong giới hạn. */
  async rateLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
    return (await this.bump(key, windowSec)) <= limit;
  }

  /** Số lần đã đếm trong cửa sổ hiện tại và số giây còn lại của cửa sổ (0 nếu chưa có). */
  async peek(key: string): Promise<{ count: number; ttl: number }> {
    const k = `rl:${key}`;
    if (this.down) {
      this.degrade('rateLimit', new Error(`Redis ${this.client.status}`));
      return this.mem.peek(k);
    }
    try {
      const [count, ttl] = await Promise.all([this.client.get(k), this.client.ttl(k)]);
      const mem = this.mem.peek(k);
      return { count: Math.max(count ? +count : 0, mem.count), ttl: Math.max(0, ttl, mem.ttl) };
    } catch (e) {
      this.degrade('rateLimit', e);
      return this.mem.peek(k);
    }
  }

  /** Tăng bộ đếm (cửa sổ windowSec tính từ lần đầu), trả về giá trị mới. */
  async bump(key: string, windowSec: number): Promise<number> {
    const k = `rl:${key}`;
    if (this.down) {
      this.degrade('rateLimit', new Error(`Redis ${this.client.status}`));
      return this.mem.bump(k, windowSec).n;
    }
    try {
      const n = await this.client.incr(k);
      if (n === 1) await this.client.expire(k, windowSec);
      return n;
    } catch (e) {
      this.degrade('rateLimit', e);
      return this.mem.bump(k, windowSec).n;
    }
  }

  async clear(...keys: string[]): Promise<void> {
    if (!keys.length) return;
    for (const k of keys) this.mem.clear(`rl:${k}`);
    if (this.down) return;
    try {
      await this.client.del(...keys.map((k) => `rl:${k}`));
    } catch (e) {
      this.degrade('rateLimit', e);
    }
  }

  /** Khoá phân tán đơn giản (SET NX PX). Trả về hàm nhả khoá, hoặc null nếu nơi khác đang giữ. Redis lỗi thì dùng khoá thuê trong CSDL. */
  async tryLock(key: string, ttlMs: number): Promise<(() => Promise<void>) | null> {
    const token = randomBytes(12).toString('base64url');
    if (this.down && this.prisma) {
      this.degrade('lock', new Error(`Redis ${this.client.status}`));
      return this.leaseLock(key, ttlMs, token);
    }
    try {
      const ok = await this.client.set(`lock:${key}`, token, 'PX', ttlMs, 'NX');
      if (ok !== 'OK') return null;
      return async () => {
        // chỉ xoá khi còn là khoá của mình
        await this.client.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, `lock:${key}`, token).catch(() => undefined);
      };
    } catch (e) {
      if (!this.prisma) throw e;
      this.degrade('lock', e);
      return this.leaseLock(key, ttlMs, token);
    }
  }

  /**
   * Khoá thuê trong CSDL: lấy được khi chưa ai giữ hoặc khoá cũ đã hết hạn (máy giữ khoá chết giữa chừng).
   * Một câu lệnh INSERT … ON CONFLICT nên hai máy cùng lấy thì chỉ một máy được.
   */
  async leaseLock(key: string, ttlMs: number, token = randomBytes(12).toString('base64url')): Promise<(() => Promise<void>) | null> {
    if (!this.prisma) return null;
    const until = new Date(Date.now() + ttlMs);
    const got = await this.prisma.$queryRaw<{ token: string }[]>`
      INSERT INTO job_leases (key, token, expires_at) VALUES (${key}, ${token}, ${until})
      ON CONFLICT (key) DO UPDATE SET token = EXCLUDED.token, expires_at = EXCLUDED.expires_at, created_at = now()
      WHERE job_leases.expires_at < now()
      RETURNING token`;
    if (!got.length || got[0].token !== token) return null;
    const db = this.prisma;
    return async () => {
      await db.$executeRaw`DELETE FROM job_leases WHERE key = ${key} AND token = ${token}`.catch(() => undefined);
    };
  }
}
