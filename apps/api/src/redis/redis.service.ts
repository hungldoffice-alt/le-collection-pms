import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

/** Kết nối Redis dùng chung: khoá giữ phòng có TTL, giới hạn tần suất, khoá phân tán cho tác vụ nền. */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly log = new Logger('Redis');
  readonly client = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379', { maxRetriesPerRequest: 2, keyPrefix: process.env.REDIS_PREFIX ?? 'lc:' });

  constructor() {
    this.client.on('error', (e) => this.log.warn(`Redis: ${e.message}`));
  }

  async onModuleDestroy() {
    await this.client.quit().catch(() => undefined);
  }

  /** Đếm số lần trong cửa sổ thời gian; trả true nếu còn trong giới hạn. */
  async rateLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
    const k = `rl:${key}`;
    const n = await this.client.incr(k);
    if (n === 1) await this.client.expire(k, windowSec);
    return n <= limit;
  }

  /** Số lần đã đếm trong cửa sổ hiện tại và số giây còn lại của cửa sổ (0 nếu chưa có). */
  async peek(key: string): Promise<{ count: number; ttl: number }> {
    const k = `rl:${key}`;
    const [count, ttl] = await Promise.all([this.client.get(k), this.client.ttl(k)]);
    return { count: count ? +count : 0, ttl: Math.max(0, ttl) };
  }

  /** Tăng bộ đếm (cửa sổ windowSec tính từ lần đầu), trả về giá trị mới. */
  async bump(key: string, windowSec: number): Promise<number> {
    const k = `rl:${key}`;
    const n = await this.client.incr(k);
    if (n === 1) await this.client.expire(k, windowSec);
    return n;
  }

  async clear(...keys: string[]): Promise<void> {
    if (keys.length) await this.client.del(...keys.map((k) => `rl:${k}`));
  }

  /** Khoá phân tán đơn giản (SET NX PX). Trả về hàm nhả khoá, hoặc null nếu nơi khác đang giữ. */
  async tryLock(key: string, ttlMs: number): Promise<(() => Promise<void>) | null> {
    const token = Math.random().toString(36).slice(2);
    const ok = await this.client.set(`lock:${key}`, token, 'PX', ttlMs, 'NX');
    if (ok !== 'OK') return null;
    return async () => {
      // chỉ xoá khi còn là khoá của mình
      await this.client.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, `lock:${key}`, token);
    };
  }
}
