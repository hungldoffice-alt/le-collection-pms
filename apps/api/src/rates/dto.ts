import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { MealPlan } from '@lc/db';
import { POSTABLE_DEPARTMENTS, PROMO_REDEMPTION_RULES, type PromoRedemptionRule } from '@lc/shared';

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
  /** Ngừng bán khi còn đặt phòng sắp đến dùng mã này: chuyển các đặt phòng đó sang mã giá khác (giữ nguyên giá từng đêm) */
  @IsOptional() @IsUUID() migrateToRatePlanId?: string;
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
  @IsIn(POSTABLE_DEPARTMENTS) department!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @Matches(VND) adultAmount!: string;
  @IsOptional() @Matches(VND) childAmount?: string;
  /** Tính một lần cho cả kỳ ở (đưa đón…), ghi vào đêm đầu */
  @IsOptional() @IsBoolean() perStay?: boolean;
  /** Phase 143: cơ sở anh em cung cấp (spa, ăn uống, đưa đón, tour); bỏ trống = chính cơ sở bán */
  @IsOptional() @IsString() @MaxLength(40) deliveryPropertyId?: string | null;
  /** số lượt dùng mỗi lần ghi (mỗi đêm, hoặc cả kỳ ở nếu perStay) */
  @IsOptional() @IsInt() @Min(1) @Max(20) entitlementQty?: number;
}
export class PackagesDto {
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PackageLine) packages!: PackageLine[];
}
export class QuoteQuery {
  @IsOptional() @IsUUID() ratePlanId?: string;
  @IsUUID() roomTypeId!: string;
  @Matches(DATE) checkIn!: string;
  @Matches(DATE) checkOut!: string;
  /** Mã khuyến mãi, cách nhau dấu phẩy */
  @IsOptional() @Matches(/^[A-Za-z0-9_,-]{2,120}$/) promo?: string;
}

export class PromotionDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã khuyến mãi: chữ in hoa, số, - _ (2–20 ký tự)' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsIn(['PERCENT', 'AMOUNT']) kind!: 'PERCENT' | 'AMOUNT';
  /** PERCENT: phần vạn (1000 = 10%) */
  @IsOptional() @IsInt() @Min(1) @Max(10000) valueBp?: number;
  /** AMOUNT: VND mỗi đêm */
  @IsOptional() @Matches(VND) amount?: string;
  @IsOptional() @IsBoolean() stackable?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(999) priority?: number;
  @IsOptional() @Matches(DATE) stayFrom?: string;
  @IsOptional() @Matches(DATE) stayTo?: string;
  @IsOptional() @IsInt() @Min(1) @Max(60) minNights?: number;
  /** Phase 157: UNLIMITED | ONCE_PER_GUEST | FIRST_STAY */
  @IsOptional() @IsIn(PROMO_REDEMPTION_RULES) redemptionRule?: PromoRedemptionRule;
  /** 20/12/2026: khoảng thời gian được nhập mã (ISO, vd 2027-01-01T00:00:00+07:00); khác stayFrom/stayTo là ngày ở */
  @IsOptional() @IsISO8601() validFrom?: string;
  @IsOptional() @IsISO8601() validTo?: string;
  /** 20/12/2026: các cơ sở khác cũng dùng được mã (vd LE_GARDEN, LE_JARDIN) */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @Matches(/^[A-Z][A-Z0-9_]{2,29}$/, { each: true }) applicablePropertyIds?: string[];
}
export class UpdatePromotionDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsBoolean() stackable?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(999) priority?: number;
  @IsOptional() @IsInt() @Min(1) @Max(10000) valueBp?: number;
  @IsOptional() @Matches(VND) amount?: string;
  @IsOptional() @Matches(/^(\d{4}-\d{2}-\d{2})?$/) stayFrom?: string;
  @IsOptional() @Matches(/^(\d{4}-\d{2}-\d{2})?$/) stayTo?: string;
  @IsOptional() @IsInt() @Min(1) @Max(60) minNights?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsIn(PROMO_REDEMPTION_RULES) redemptionRule?: PromoRedemptionRule;
  /** chuỗi rỗng = bỏ giới hạn */
  @IsOptional() @Matches(/^(\d{4}-\d{2}-\d{2}T[0-9:.]+(Z|[+-]\d{2}:\d{2}))?$/) validFrom?: string;
  @IsOptional() @Matches(/^(\d{4}-\d{2}-\d{2}T[0-9:.]+(Z|[+-]\d{2}:\d{2}))?$/) validTo?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @Matches(/^[A-Z][A-Z0-9_]{2,29}$/, { each: true }) applicablePropertyIds?: string[];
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
  @IsOptional() @IsIn(POSTABLE_DEPARTMENTS) department?: string;
  @IsOptional() @IsBoolean() forHousekeeping?: boolean;
}
export class UpdateSpecialServiceDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @Matches(VND) price?: string;
  @IsOptional() @IsIn(POSTABLE_DEPARTMENTS) department?: string;
  @IsOptional() @IsBoolean() forHousekeeping?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class BookServiceDto {
  @IsUUID() serviceId!: string;
  @Matches(DATE) serviceDate!: string;
  @IsOptional() @IsInt() @Min(1) @Max(50) quantity?: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

