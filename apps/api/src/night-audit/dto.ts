import { IsBoolean, IsOptional } from 'class-validator';

export class RunNightAuditDto {
  /** true = khách đến chưa nhận phòng được đánh NO_SHOW và nhả phòng */
  @IsOptional() @IsBoolean() markNoShows?: boolean;
}
