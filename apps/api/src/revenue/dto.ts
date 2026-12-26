import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min, ValidateIf } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,12}$/;

export class CalendarQuery {
  @Matches(DATE, { message: 'Từ ngày dạng YYYY-MM-DD' }) from: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(62) days?: number;
  @IsOptional() @IsUUID() ratePlanId?: string;
}

/** Áp giới hạn bán cho nhiều hạng phòng trong một khoảng ngày. Trường bỏ trống = giữ nguyên; null = bỏ giới hạn đó. */
export class RestrictionDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsUUID('all', { each: true }) roomTypeIds: string[];
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  /** Chỉ áp các thứ trong tuần này (0 = Chủ nhật … 6 = Thứ bảy); bỏ trống = mọi ngày */
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) weekdays?: number[];
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) @Max(60) minStay?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) @Max(365) maxStay?: number | null;
  @IsOptional() @IsBoolean() cta?: boolean;
  @IsOptional() @IsBoolean() ctd?: boolean;
  @IsOptional() @IsBoolean() closed?: boolean;
  /** Xoá mọi giới hạn trong khoảng */
  @IsOptional() @IsBoolean() clear?: boolean;
}

/** Đặt giá một mã giá cho một hạng phòng theo từng ngày trong khoảng (ghi đè giá theo mùa đang có) */
export class DailyPriceDto {
  @IsUUID() roomTypeId: string;
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @Matches(MONEY, { message: 'Giá phải là số nguyên VND' }) price: string;
}

export class CheckQuery {
  @IsUUID() roomTypeId: string;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
  /** số phòng của hạng này trong đặt phòng (để biết có lấn phòng đang giữ cho đối tác không) */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) rooms?: number;
  @IsOptional() @IsIn(['1']) strict?: string;
}
