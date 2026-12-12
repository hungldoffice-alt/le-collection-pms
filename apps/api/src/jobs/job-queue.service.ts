import { ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { can, type AuthUser } from '../auth/auth.types';
import { runsBackground } from '../common/runtime-role';
import { RedisService } from '../redis/redis.service';

type Handler = (data: Record<string, unknown>) => Promise<unknown>;
export type JobState = { id: string; name: string; state: 'queued' | 'active' | 'completed' | 'failed'; actor: string | null; propertyId: string | null; queuedAt: string; finishedAt?: string; result?: unknown; error?: string };

const QUEUE = 'lc-heavy';
const KEEP_SEC = 3 * 24 * 3600;

/**
 * Phase 52: hàng đợi việc nặng (Night Audit hàng loạt, xuất bản dự phòng, lập báo cáo lớn) để API lễ tân không bị chậm.
 * - JOB_QUEUE=redis: đẩy vào BullMQ trên Redis; tiến trình worker (API_ROLE=worker hoặc all) xử lý, JOB_CONCURRENCY việc cùng lúc.
 * - mặc định (inline): chạy ngay trong tiến trình hiện tại, không chờ (một máy chủ như HUNGLD).
 * Trạng thái việc lưu ở Redis (job:<id>, giữ 3 ngày) để màn hình hỏi lại; chỉ người đẩy việc hoặc quản trị xem được.
 */
@Injectable()
export class JobQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Jobs');
  private readonly handlers = new Map<string, Handler>();
  private queue?: Queue;
  private worker?: Worker;
  private conn?: IORedis;

  constructor(private readonly redis: RedisService) {}

  mode(): 'redis' | 'inline' {
    return process.env.JOB_QUEUE === 'redis' ? 'redis' : 'inline';
  }

  register(name: string, handler: Handler) {
    this.handlers.set(name, handler);
  }

  onModuleInit() {
    if (this.mode() !== 'redis') return;
    // BullMQ cần kết nối riêng không giới hạn số lần thử lại; tiền tố tách khỏi khoá của ứng dụng
    this.conn = new IORedis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379', { maxRetriesPerRequest: null });
    this.conn.on('error', (e) => this.log.warn(`Redis (queue): ${e.message}`));
    const prefix = `${process.env.REDIS_PREFIX ?? 'lc:'}bull`;
    this.queue = new Queue(QUEUE, { connection: this.conn, prefix });
    if (runsBackground()) {
      this.worker = new Worker(QUEUE, (job: Job) => this.execute(job.id as string, job.name, job.data as Record<string, unknown>), { connection: this.conn, prefix, concurrency: Math.max(1, +(process.env.JOB_CONCURRENCY ?? 1)) });
      this.worker.on('error', (e) => this.log.warn(`Worker: ${e.message}`));
    }
  }

  async onModuleDestroy() {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    await this.conn?.quit().catch(() => undefined);
  }

  private async save(s: JobState) {
    await this.redis.client.set(`job:${s.id}`, JSON.stringify(s), 'EX', KEEP_SEC);
  }

  private async load(id: string): Promise<JobState | null> {
    const raw = await this.redis.client.get(`job:${id}`);
    return raw ? (JSON.parse(raw) as JobState) : null;
  }

  private async execute(id: string, name: string, data: Record<string, unknown>) {
    const handler = this.handlers.get(name);
    const s = (await this.load(id)) ?? { id, name, state: 'queued', actor: (data.actor as string) ?? null, propertyId: (data.propertyId as string) ?? null, queuedAt: new Date().toISOString() };
    if (!handler) {
      await this.save({ ...s, state: 'failed', error: `Chưa đăng ký việc ${name}`, finishedAt: new Date().toISOString() });
      throw new Error(`Chưa đăng ký việc ${name}`);
    }
    await this.save({ ...s, state: 'active' });
    try {
      const result = JSON.parse(JSON.stringify((await handler(data)) ?? null, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
      await this.save({ ...s, state: 'completed', result, finishedAt: new Date().toISOString() });
      return result;
    } catch (e) {
      await this.save({ ...s, state: 'failed', error: e instanceof Error ? e.message : String(e), finishedAt: new Date().toISOString() });
      throw e;
    }
  }

  /** Đẩy việc; trả mã việc để hỏi trạng thái ở GET jobs/:id. */
  async enqueue(name: string, data: Record<string, unknown> & { actor?: string; propertyId?: string }): Promise<JobState> {
    if (!this.handlers.has(name)) throw new NotFoundException(`Chưa đăng ký việc ${name}`);
    const id = randomUUID();
    const s: JobState = { id, name, state: 'queued', actor: data.actor ?? null, propertyId: data.propertyId ?? null, queuedAt: new Date().toISOString() };
    await this.save(s);
    if (this.queue) {
      await this.queue.add(name, data, { jobId: id, attempts: 1, removeOnComplete: { age: KEEP_SEC }, removeOnFail: { age: KEEP_SEC } });
    } else {
      setImmediate(() => void this.execute(id, name, data).catch((e) => this.log.warn(`${name}: ${e instanceof Error ? e.message : e}`)));
    }
    return s;
  }

  async status(id: string, u: AuthUser) {
    const s = await this.load(id);
    if (!s) throw new NotFoundException('Không có việc này (hoặc đã quá 3 ngày)');
    if (s.actor !== u.username && !can(u, [], null)) throw new ForbiddenException('Chỉ người tạo việc được xem trạng thái');
    return s;
  }

  /** Số việc đang chờ / đang chạy (trang sức khoẻ hệ thống) */
  async counts() {
    if (!this.queue) return { mode: this.mode(), waiting: 0, active: 0, failed: 0 };
    const c = await this.queue.getJobCounts('waiting', 'active', 'failed');
    return { mode: this.mode(), waiting: c.waiting ?? 0, active: c.active ?? 0, failed: c.failed ?? 0 };
  }
}
