import { FilingPeriod } from '@lc/db';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class StatutoryProfileDto {
  @IsEnum(FilingPeriod) vatPeriod!: FilingPeriod;
  @IsEnum(FilingPeriod) pitPeriod!: FilingPeriod;
  @IsBoolean() fctEnabled!: boolean;
  @IsBoolean() siEnabled!: boolean;
  @IsInt() @IsIn([3, 6, 9, 12], { message: 'Năm tài chính kết thúc vào tháng 3, 6, 9 hoặc 12' }) fiscalYearEndMonth!: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CompleteObligationDto {
  /** số biên nhận / mã giao dịch nộp hồ sơ; kiểm tra độ dài ở service để trả mã lỗi RECEIPT_REQUIRED */
  @IsOptional() @IsString() @MaxLength(120) receiptRef?: string;
  @IsOptional() @IsUUID() mediaId?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ReasonDto {
  @IsString() @MaxLength(500) reason!: string;
}

export class DueDateDto {
  @Matches(DATE, { message: 'Ngày dạng yyyy-mm-dd' }) dueDate!: string;
  @IsOptional() @IsString() @MaxLength(500) reason!: string;
}
