import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export const VIP_LEVELS = ['VIP1', 'VIP2', 'VIP3'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class GuestListQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsIn(['VIP', ...VIP_LEVELS]) vip?: string;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === '1' || value === true) @IsBoolean() blacklisted?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) page?: number;
  /** Rà giao diện 26/12: recent = khách ở gần đây nhất lên đầu (mặc định: hồ sơ mới tạo lên đầu). */
  @IsOptional() @IsIn(['recent']) sort?: 'recent';
  /** Số hồ sơ mỗi trang, mặc định 50. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(10) @Max(100) size?: number;
}

export class UpdateGuestDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) fullName?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(3) nationality?: string;
  @IsOptional() @Matches(DATE) dateOfBirth?: string;
  @IsOptional() @IsIn(['MALE', 'FEMALE', 'OTHER']) gender?: 'MALE' | 'FEMALE' | 'OTHER';
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsIn(['CCCD', 'PASSPORT', 'OTHER']) idType?: string;
  @IsOptional() @IsString() @MaxLength(30) idNumber?: string;
  /** chuỗi rỗng = bỏ hạng VIP */
  @IsOptional() @IsIn(['', ...VIP_LEVELS]) vip?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(2000) preferences?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsBoolean() blacklisted?: boolean;
  @IsOptional() @IsString() @MaxLength(500) blacklistReason?: string;
}

export class MergeGuestsDto {
  /** Các hồ sơ trùng sẽ gộp vào hồ sơ trên đường dẫn */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsUUID('4', { each: true }) fromIds: string[];
  /** Lý do gộp (bắt buộc ở giao diện, mức xác nhận 2), ghi vào nhật ký */
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class PurgeIdDto {
  /** Số ngày lưu kể từ ngày đi gần nhất (tối thiểu 180) */
  @IsOptional() @Type(() => Number) @IsInt() @Min(180) @Max(3650) days?: number;
  @IsOptional() @IsBoolean() apply?: boolean;
}

/** Phase 62: lý do xem đầy đủ giấy tờ khách (ghi nhật ký) */
export class PiiRevealDto {
  @IsString() @Length(5, 200) reason!: string;
}

/** Phase 112: một sở thích / dị ứng / ăn kiêng của khách (dùng chung toàn chuỗi) */
export class AddPreferenceDto {
  @IsIn(['ALLERGY', 'DIET', 'PILLOW', 'BED', 'ROOM', 'AMENITY', 'OTHER']) category!: string;
  @IsString() @Length(1, 120) value!: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class RemovePreferenceDto {
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}
