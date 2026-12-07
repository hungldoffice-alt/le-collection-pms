import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Response } from 'express';

/** Lỗi nghiệp vụ dạng RangeError (ngày, tỷ lệ sai) trả 400; lỗi không lường trước trả 500 và ghi log. */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (e instanceof HttpException) return res.status(e.getStatus()).json(e.getResponse());
    if (e instanceof RangeError) return res.status(HttpStatus.BAD_REQUEST).json({ statusCode: 400, message: e.message });
    this.log.error(e);
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Lỗi máy chủ' });
  }
}
