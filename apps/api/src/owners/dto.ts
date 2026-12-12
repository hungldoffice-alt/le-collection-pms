import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class DateRange {
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
}

export class OwnerContractDto {
  @IsString() @MinLength(2) @MaxLength(200) ownerName: string;
  @IsOptional() @IsString() @MaxLength(60) contractNo?: string;
  @Matches(DATE) startDate: string;
  @IsOptional() @Matches(DATE) endDate?: string;
  /** Phòng thuộc chủ này; bỏ trống = cả cơ sở */
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('4', { each: true }) roomIds?: string[];
  /** Hoặc nhập số phòng (vd A701); hệ thống tự đổi sang mã phòng */
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) @MaxLength(20, { each: true }) roomNumbers?: string[];
  @IsInt() @Min(0) @Max(10000) mgmtFeeBp: number;
  @IsInt() @Min(0) @Max(10000) ffeReserveBp: number;
  @IsOptional() @IsBoolean() deductCommission?: boolean;
  @IsOptional() @IsBoolean() deductConsumables?: boolean;
  @IsInt() @Min(0) @Max(366) annualFreeNights: number;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => DateRange) blackoutDates?: DateRange[];
  @IsOptional() @Matches(/^\d{1,12}$/) turnoverFee?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class SettlementQuery {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month: string;
}
