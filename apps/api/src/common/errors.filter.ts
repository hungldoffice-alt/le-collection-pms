import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Response } from 'express';
import { dmyText } from '@lc/shared';

/** Thông báo lỗi trả người dùng: mọi ngày yyyy-mm-dd đổi thành dd/mm/yyyy */
const vnDates = (body: unknown): unknown => {
  if (typeof body === 'string') return dmyText(body);
  if (Array.isArray(body)) return body.map(vnDates);
  if (body && typeof body === 'object') {
    const o = body as Record<string, unknown>;
    return 'message' in o ? { ...o, message: vnDates(o.message) } : o;
  }
  return body;
};

/** Lỗi nghiệp vụ dạng RangeError (ngày, tỷ lệ sai) trả 400; lỗi không lường trước trả 500 và ghi log. */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (e instanceof HttpException) return res.status(e.getStatus()).json(vnDates(e.getResponse()));
    // Lỗi do trigger sổ kế toán trong CSDL (GL_PERIOD_CLOSED, GL_UNBALANCED…): trả 409 kèm thông điệp tiếng Việt
    // Phase 133-136: hồ sơ niêm phong, năm đã khoá, dòng giữ giá, hoa hồng đã chốt, bảng chỉ ghi thêm
    // Phase 143-144: quyền dùng gói đã xử lý, dòng chi phí hạ tầng
    // Phase 145-147: lịch bảo trì đã kết thúc / huỷ, phiên bản quy chuẩn thương hiệu đã khoá
    // Phase 149-152: đồ thất lạc đã đóng, lỗi khoá đã xử lý, khoản điều chỉnh thuế
    // Phase 173-176: lô hàng ra đảo đã cho chạy / đã dỡ, phiếu đòi tiền đã tất toán, vỏ bao bì
    const gl = e instanceof Error ? /((?:GL|FOLIO|SHIFT|LIABILITY|FISCAL|PRICE|AFFILIATE|APPEND|PACKAGE|FINOPS|MAINTENANCE|BRAND|LOST|LOCK|TAX|ATTRITION|LAUNDRY|ECONTRACT|PROMO|LOYALTY|WATER|RECALL|BATCH|KEYROLE|ACTING|RISK|RETENTION|SNAG|READINESS|RAMP|INBOX|SOFTHOLD|PREARRIVAL|WINBACK|HSE|FREIGHT|CLAIM|PACKAGING|PROFIT)_[A-Z_]+): ([^\n"\\]+)/.exec(e.message) : null;
    if (gl) return res.status(HttpStatus.CONFLICT).json({ statusCode: 409, code: gl[1], message: dmyText(gl[2].trim()) });
    if (e instanceof RangeError) return res.status(HttpStatus.BAD_REQUEST).json({ statusCode: 400, message: dmyText(e.message) });
    this.log.error(e);
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Lỗi máy chủ' });
  }
}
