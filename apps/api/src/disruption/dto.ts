import { IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { DISRUPTION_KINDS } from '@lc/shared';

export class AdvisoryDto {
  @IsIn(DISRUPTION_KINDS) kind!: (typeof DISRUPTION_KINDS)[number];
  @IsString() @MinLength(3) @MaxLength(200) title!: string;
  /** cấp độ rủi ro thiên tai, cấp gió, mức cảnh báo… */
  @IsOptional() @IsString() @MaxLength(60) level?: string;
  @IsString() @MinLength(3, { message: 'Ghi cơ quan phát bản tin (ít nhất 3 ký tự)' }) @MaxLength(200) source!: string;
  @IsString() @MinLength(3, { message: 'Ghi số / ký hiệu bản tin hoặc đường dẫn (ít nhất 3 ký tự)' }) @MaxLength(300) reference!: string;
  @IsISO8601() startsAt!: string;
  @IsOptional() @IsISO8601() endsAt?: string;
  @IsOptional() @Matches(/^\d{1,4}(\.\d{1,2})?$/, { message: 'Số giờ mất điện tối đa 2 số lẻ' }) outageHours?: string;
  @IsOptional() @IsUUID() forceMajeureEventId?: string;
}
export class AdvisoryLinkDto {
  @ValidateIf((o) => o.forceMajeureEventId !== null) @IsUUID() forceMajeureEventId!: string | null;
}
export class AdvisoryVoidDto {
  @IsString() @MinLength(10, { message: 'Ghi lý do huỷ (ít nhất 10 ký tự)' }) @MaxLength(300) reason!: string;
}
export class LossReportQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsUUID() eventId?: string;
  @IsOptional() @IsIn(['csv', 'xlsx']) format?: string;
}
