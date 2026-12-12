import { IsBoolean, IsOptional } from 'class-validator';

export class RunNightAuditDto {
  /** true = khách đến chưa nhận phòng được đánh NO_SHOW và nhả phòng */
  @IsOptional() @IsBoolean() markNoShows?: boolean;
  /** Phase 52: true = đẩy vào hàng đợi việc nặng, trả 202 kèm mã việc (hỏi lại ở GET jobs/:id) */
  @IsOptional() @IsBoolean() async?: boolean;
}
