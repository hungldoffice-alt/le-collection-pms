import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Emitter } from '@socket.io/redis-emitter';
import IORedis from 'ioredis';
import type { ServerOptions } from 'socket.io';

/** Phase 52: kênh socket.io dùng chung giữa nhiều bản sao API qua Redis pub/sub (REALTIME_ADAPTER=redis). */
export const realtimeRedisEnabled = () => process.env.REALTIME_ADAPTER === 'redis';
const url = () => process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
export const realtimeKey = () => `${process.env.REDIS_PREFIX ?? 'lc:'}socket.io`;

export class RedisIoAdapter extends IoAdapter {
  private ctor?: ReturnType<typeof createAdapter>;

  constructor(app: INestApplicationContext) {
    super(app);
  }

  connect() {
    const pub = new IORedis(url(), { maxRetriesPerRequest: null });
    const sub = pub.duplicate();
    this.ctor = createAdapter(pub, sub, { key: realtimeKey() });
  }

  createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, options);
    if (this.ctor) server.adapter(this.ctor);
    return server;
  }
}

/** Tiến trình worker không mở socket.io: phát sự kiện qua Redis để các bản sao API chuyển tới màn hình đang mở. */
export function createRealtimeEmitter() {
  return new Emitter(new IORedis(url(), { maxRetriesPerRequest: null }), { key: realtimeKey() }).of('/realtime');
}
