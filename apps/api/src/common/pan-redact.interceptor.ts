import { BadRequestException, CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { redactDeep } from '@lc/shared';
import type { Request } from 'express';
import type { Observable } from 'rxjs';

/**
 * Phase 62 (PCI-DSS): mọi request (kể cả webhook) được làm sạch TRƯỚC khi tới validate và xử lý:
 * bỏ trường CVV / CVC, che số thẻ (PAN) còn 4 số cuối, kể cả số thẻ lẫn trong ô ghi chú / tham chiếu.
 * Nhờ vậy không có đường nào ghi số thẻ đầy đủ xuống CSDL, Redis (khoá idempotency, hàng đợi) hay log.
 * Chữ ký webhook vẫn kiểm trên rawBody gốc (Express giữ riêng), nên làm sạch không làm hỏng xác thực.
 */
@Injectable()
export class PanRedactInterceptor implements NestInterceptor {
  private readonly log = new Logger('PCI');

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() === 'http') {
      const req = ctx.switchToHttp().getRequest<Request>();
      let n = 0;
      if (req.body && typeof req.body === 'object') {
        const r = redactDeep(req.body);
        if (r.changed) req.body = r.value;
        n += r.changed;
      }
      // số thẻ trên địa chỉ (query) sẽ nằm trong log truy cập của proxy: từ chối luôn
      if (req.query && Object.keys(req.query).length && redactDeep({ ...req.query }).changed) throw new BadRequestException('Không gửi số thẻ hoặc mã CVV trên địa chỉ trang');
      // chỉ ghi đường dẫn và số trường, không ghi nội dung
      if (n) this.log.warn(`Đã che ${n} trường dữ liệu thẻ trong ${req.method} ${req.path}`);
    }
    return next.handle();
  }
}
