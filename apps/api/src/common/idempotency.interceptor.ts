import { BadRequestException, CallHandler, HttpStatus, ConflictException, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { createHash } from 'crypto';
import type { Request, Response } from 'express';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { from, Observable, of } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { RedisService } from '../redis/redis.service';

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const TTL_SEC = 24 * 3600;
const KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * Chống ghi trùng khi bấm hai lần hoặc mạng gửi lại: yêu cầu ghi có header Idempotency-Key (hoặc X-Idempotency-Key)
 * thì kết quả lần đầu được giữ 24 giờ; gửi lại cùng khoá (cùng người, cùng đường dẫn) nhận lại đúng kết quả đó,
 * không thực hiện lần hai. Đang xử lý thì trả 409. Lỗi thì xoá khoá để thử lại được. Không có header thì chạy như thường.
 * Redis lỗi thì bỏ qua (không chặn nghiệp vụ); các khoá chống trùng trong CSDL (sourceKey, UNIQUE) vẫn còn.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly log = new Logger('Idempotency');
  constructor(private readonly redis: RedisService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    const raw = req.headers['idempotency-key'] ?? req.headers['x-idempotency-key'];
    const key = Array.isArray(raw) ? raw[0] : raw;
    if (!key || !WRITE.has(req.method)) return next.handle();
    if (!KEY_RE.test(key)) throw new BadRequestException('Idempotency-Key phải 8-100 ký tự chữ, số, gạch');
    const scope = `${req.user?.id ?? 'anon'}|${req.method}|${req.originalUrl.split('?')[0]}|${key}`;
    const rk = `idem:${createHash('sha256').update(scope).digest('hex')}`;
    return from(this.claim(rk)).pipe(
      mergeMap((prior) => {
        if (prior === 'BYPASS') return next.handle();
        if (prior === 'PENDING') throw new ConflictException('Yêu cầu này đang được xử lý, vui lòng chờ');
        if (prior) {
          res.status(prior.status);
          res.setHeader('Idempotent-Replayed', 'true');
          return of(prior.body);
        }
        // mã trạng thái Nest sẽ trả: @HttpCode nếu có, mặc định POST 201, còn lại 200
        const status = (Reflect.getMetadata(HTTP_CODE_METADATA, ctx.getHandler()) as number | undefined) ?? (req.method === 'POST' ? HttpStatus.CREATED : HttpStatus.OK);
        return next.handle().pipe(
          mergeMap(async (body) => {
            await this.redis.client.set(rk, JSON.stringify({ state: 'DONE', status, body: body ?? null }), 'EX', TTL_SEC).catch(() => undefined);
            return body;
          }),
          catchError(async (e) => {
            await this.redis.client.del(rk).catch(() => undefined);
            throw e;
          }),
        );
      }),
    );
  }

  /** null = lần đầu (đã giữ chỗ), 'PENDING' = lần khác đang chạy, object = kết quả cũ, 'BYPASS' = Redis lỗi */
  private async claim(rk: string): Promise<null | 'PENDING' | 'BYPASS' | { status: number; body: unknown }> {
    try {
      const ok = await this.redis.client.set(rk, JSON.stringify({ state: 'PENDING' }), 'EX', TTL_SEC, 'NX');
      if (ok === 'OK') return null;
      const v = JSON.parse((await this.redis.client.get(rk)) ?? '{"state":"PENDING"}') as { state: string; status?: number; body?: unknown };
      return v.state === 'DONE' ? { status: v.status ?? 200, body: v.body } : 'PENDING';
    } catch (e) {
      this.log.warn(`Bỏ qua Idempotency-Key do Redis lỗi: ${(e as Error).message}`);
      return 'BYPASS';
    }
  }
}
