import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, IsObject } from 'class-validator';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ComputePayrollDto {
  @Matches(MONTH) month: string;
}
export class PayrollLineDto {
  @Matches(/^\d{1,12}$/) bonus: string;
  /** trừ tạm ứng (đ) */
  @IsOptional() @Matches(/^\d{1,12}$/) advance?: string;
  /** cộng bù / truy lĩnh (đ, có thể âm khi truy thu) */
  @IsOptional() @Matches(/^-?\d{1,12}$/) adjustment?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
export class PayPayrollDto {
  @IsIn(['BANK', 'CASH']) method: 'BANK' | 'CASH';
  @Matches(DATE) date: string;
}
export class CancelPayrollDto {
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
}
export class PayrollSettingsDto {
  @IsObject() config: Record<string, unknown>;
}
export class ImportPayrollDto {
  @Matches(MONTH) month: string;
  /** mặc định xem trước; 'false' mới ghi */
  @IsOptional() @IsIn(['true', 'false']) dryRun?: string;
  /** 'true': tính BH bắt buộc cho mọi nhân viên chính thức, kể cả dòng file ghi Bảo hiểm = Không */
  @IsOptional() @IsIn(['true', 'false']) insureAllOfficial?: string;
}
