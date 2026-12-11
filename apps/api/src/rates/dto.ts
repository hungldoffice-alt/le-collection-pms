import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { MealPlan } from '@lc/db';
import { DEPARTMENTS } from '@lc/shared';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^\d{1,15}$/;
export const FX_CURRENCIES = ['USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD'];

export class RatePlanDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã giá: chữ in hoa, số, - _ (2–20 ký tự)' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsOptional() @IsIn(Object.values(MealPlan)) mealPlan?: MealPlan;
  @IsOptional() @IsBoolean() refundable?: boolean;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(999) sort?: number;
  @IsOptional() @IsInt() @Min(0) @Max(60) cancelFreeDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(30) cancelFeeNights?: number;
  @IsOptional() @IsInt() @Min(0) @Max(30) noShowFeeNights?: number;
}
export class UpdateRatePlanDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsIn(Object.values(MealPlan)) mealPlan?: MealPlan;
  @IsOptional() @IsBoolean() refundable?: boolean;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(999) sort?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(60) cancelFreeDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(30) cancelFeeNights?: number;
  @IsOptional() @IsInt() @Min(0) @Max(30) noShowFeeNights?: number;
}
export class RatePriceDto {
  @IsUUID() roomTypeId!: string;
  @Matches(DATE) fromDate!: string;
  @Matches(DATE) toDate!: string;
  @Matches(VND) price!: string;
}
export class PackageLine {
  @IsIn(Object.keys(DEPARTMENTS)) department!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @Matches(VND) adultAmount!: string;
  @IsOptional() @Matches(VND) childAmount?: string;
}
export class PackagesDto {
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PackageLine) packages!: PackageLine[];
}
export class QuoteQuery {
  @IsUUID() ratePlanId!: string;
  @IsUUID() roomTypeId!: string;
  @Matches(DATE) checkIn!: string;
  @Matches(DATE) checkOut!: string;
}
export class ExchangeRateDto {
  @IsIn(FX_CURRENCIES) currency!: string;
  @Matches(DATE) date!: string;
  @Matches(/^\d{1,9}(\.\d{1,4})?$/, { message: 'Tỷ giá là số dương, tối đa 4 số lẻ' }) rate!: string;
}

export class SpecialServiceDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/) code!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsOptional() @Matches(VND) price?: string;
  @IsOptional() @IsIn(Object.keys(DEPARTMENTS)) department?: string;
  @IsOptional() @IsBoolean() forHousekeeping?: boolean;
}
export class UpdateSpecialServiceDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @Matches(VND) price?: string;
  @IsOptional() @IsIn(Object.keys(DEPARTMENTS)) department?: string;
  @IsOptional() @IsBoolean() forHousekeeping?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class BookServiceDto {
  @IsUUID() serviceId!: string;
  @Matches(DATE) serviceDate!: string;
  @IsOptional() @IsInt() @Min(1) @Max(50) quantity?: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class LostItemDto {
  @IsString() propertyId!: string;
  @IsString() @MinLength(2) @MaxLength(100) location!: string;
  @IsOptional() @IsString() @MaxLength(20) roomNumber?: string;
  @IsString() @MinLength(3) @MaxLength(500) description!: string;
  @IsOptional() @IsString() @MaxLength(100) storedAt?: string;
  @IsOptional() @IsString() @MaxLength(100) guestName?: string;
  /** Thời điểm tìm thấy; mặc định bây giờ */
  @IsOptional() @IsString() foundAt?: string;
}
export class CloseLostItemDto {
  @IsIn(['RETURNED', 'DISPOSED']) status!: 'RETURNED' | 'DISPOSED';
  @IsOptional() @IsString() @MaxLength(100) returnedTo?: string;
  @IsString() @MinLength(3) @MaxLength(300) note!: string;
}
