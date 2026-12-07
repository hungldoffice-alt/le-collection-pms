import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@lc/db';

export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Chạy trong transaction SERIALIZABLE, tự thử lại khi PostgreSQL huỷ vì xung đột tuần tự hoá (40001)
   * hoặc deadlock (40P01). Dùng cho mọi thao tác giữ phòng.
   */
  async serializable<T>(fn: (tx: Tx) => Promise<T>, retries = 4): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 20_000, timeout: 15_000 });
      } catch (e) {
        if (attempt < retries && isRetryable(e)) {
          await new Promise((r) => setTimeout(r, 15 * 2 ** attempt + Math.random() * 20));
          continue;
        }
        throw e;
      }
    }
  }
}

export function isRetryable(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === 'P2034') return true;
    const code = (e.meta as { code?: string } | undefined)?.code;
    if (code === '40001' || code === '40P01') return true;
  }
  const msg = String((e as Error)?.message ?? '');
  return /40001|40P01|could not serialize|deadlock detected/.test(msg);
}

export function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}
