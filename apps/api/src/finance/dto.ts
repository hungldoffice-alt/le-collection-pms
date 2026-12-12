import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,15}$/;

export class LeaseDto {
  @IsString() @MinLength(2) @MaxLength(200) lessor!: string;
  @IsOptional() @IsString() @MaxLength(60) contractNo?: string;
  @Matches(DATE) startDate!: string;
  @Matches(DATE) endDate!: string;
  @Matches(MONEY) monthlyRent!: string;
  @IsOptional() @IsInt() @Min(0) @Max(5000) escalationBp?: number;
  @IsOptional() @IsInt() @Min(1) @Max(120) escalationEveryMonths?: number;
  @IsOptional() @Matches(MONEY) depositAmount?: string;
  @IsOptional() @Matches(DATE) depositPaidOn?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Phase 127: miễn tiền thuê cố định đến hết ngày (sửa chữa, chuẩn bị kinh doanh) */
  @IsOptional() @Matches(DATE) rentFreeUntil?: string;
  /** Phase 127: bậc tăng giá nhiều năm (có bậc thì bỏ qua tăng đều) */
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => LeaseStepDto) stepSchedule?: LeaseStepDto[];
  /** Phase 127: % doanh thu thuần tháng vượt ngưỡng, phần vạn (300 = 3%), tối đa 50% */
  @IsOptional() @IsInt() @Min(0) @Max(5000) revenueShareBp?: number;
  @IsOptional() @Matches(MONEY) revenueShareThreshold?: string;
}

export class LeaseStepDto {
  @IsInt() @Min(1) @Max(600) afterMonths!: number;
  @IsInt() @Min(0) @Max(10000) increaseBp!: number;
}

/** Phase 127: sửa điều khoản tính tiền thuê (phụ lục hợp đồng); tháng đã trích không đổi */
export class LeaseTermsDto {
  @IsOptional() @Matches(DATE) rentFreeUntil?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => LeaseStepDto) stepSchedule?: LeaseStepDto[];
  @IsOptional() @IsInt() @Min(0) @Max(5000) revenueShareBp?: number;
  @IsOptional() @Matches(MONEY) revenueShareThreshold?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export class DepositRefundDto {
  @Matches(DATE) refundedOn!: string;
  @Matches(MONEY) amount!: string;
}

export class LeaseAccrueDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Tháng dạng YYYY-MM' }) month!: string;
}

export class UtilityReadingDto {
  @IsIn(['ELECTRIC', 'WATER', 'GAS', 'FUEL']) meter!: 'ELECTRIC' | 'WATER' | 'GAS' | 'FUEL';
  @IsOptional() @IsString() @Matches(/^[A-Z0-9_-]{1,30}$/) meterCode?: string;
  @Matches(DATE) readingDate!: string;
  @Matches(/^\d{1,13}(\.\d{1,3})?$/) reading!: string;
  @IsOptional() @Matches(MONEY) unitCost?: string;
  /** đồng hồ thay mới / quay về 0: chỉ số kỳ này là mốc mới, không tính tiêu thụ */
  @IsOptional() @IsBoolean() meterReset?: boolean;
  /** Phase 103: công tơ điện 3 giá: chỉ số riêng của biểu thấp điểm / bình thường / cao điểm (lưu với mã công tơ MAIN:PEAK…) */
  @IsOptional() @IsIn(['OFF_PEAK', 'STANDARD', 'PEAK']) tariffWindow?: 'OFF_PEAK' | 'STANDARD' | 'PEAK';
}

export class InterCompanyDto {
  @IsString() fromPropertyId!: string;
  @IsString() toPropertyId!: string;
  @Matches(DATE) postingDate!: string;
  @Matches(/^[1-9]\d{0,14}$/) amount!: string;
  @IsString() @MinLength(5) @MaxLength(200) description!: string;
  /** bộ phận chịu chi phí ở cơ sở nhận (USALI), ví dụ ROOMS, FNB, SPA, LAUNDRY */
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
}

export class AckUtilityAlertDto {
  @IsString() @Length(3, 300) note!: string;
}
