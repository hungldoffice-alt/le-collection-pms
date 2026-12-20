import { Transform, Type } from 'class-transformer';
import { normalizePropertyCode } from '@lc/shared';
import { IsBoolean, IsEmail, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Mã cơ sở từ website: chấp nhận mã cũ (GARDEN, HOTEL…) và đổi sang LE_* */
const PropertyCodeIn = () => Transform(({ value }) => (typeof value === 'string' ? normalizePropertyCode(value) : value));

export class AvailabilityQuery {
  @PropertyCodeIn() @IsString() propertyId: string;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
}

export class CreateHoldDto {
  @PropertyCodeIn() @IsString() propertyId: string;
  @IsUUID() roomTypeId: string;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) adults?: number;
  /** Phase 71: nguồn tiếp thị (utm_source / utm_medium / utm_campaign) và mã giới thiệu; giá trị không hợp lệ bị bỏ qua */
  @IsOptional() @IsString() @MaxLength(100) utmSource?: string;
  @IsOptional() @IsString() @MaxLength(100) utmMedium?: string;
  @IsOptional() @IsString() @MaxLength(100) utmCampaign?: string;
  @IsOptional() @IsString() @MaxLength(100) referralCode?: string;
}

export class HoldGuestDto {
  @IsString() @MinLength(2) fullName: string;
  @IsString() @Matches(/^[0-9+ ]{8,15}$/, { message: 'Số điện thoại không hợp lệ' }) phone: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() nationality?: string;
}

export class ConfirmHoldDto {
  @ValidateNested() @Type(() => HoldGuestDto) guest: HoldGuestDto;
  /** Khách đồng ý xử lý dữ liệu cá nhân (Luật BVDLCN 2025): bắt buộc true */
  @IsBoolean() consent: boolean;
  @IsOptional() @IsString() note?: string;
}
