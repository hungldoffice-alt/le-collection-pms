import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const MONEY = /^\d{1,12}$/;

export class CreateRoomTypeDto {
  @Matches(/^[A-Z0-9_]{2,12}$/, { message: 'Mã hạng phòng: 2-12 chữ in hoa, số hoặc _' }) code: string;
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(20) maxAdults: number;
  @Matches(MONEY, { message: 'Giá phải là số nguyên VND' }) baseRate: string;
  @IsOptional() @Matches(MONEY) extraBedRate?: string;
}
export class UpdateRoomTypeDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) maxAdults?: number;
  @IsOptional() @Matches(MONEY, { message: 'Giá phải là số nguyên VND' }) baseRate?: string;
  @IsOptional() @Matches(MONEY) extraBedRate?: string;
}
export class CreateRoomDto {
  @Matches(/^[A-Za-z0-9-]{1,12}$/, { message: 'Số phòng: tối đa 12 ký tự chữ, số hoặc -' }) number: string;
  @IsUUID() roomTypeId: string;
}
export class UpdateRoomDto {
  @IsOptional() @IsUUID() roomTypeId?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class AuditQuery {
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
  @IsOptional() @IsString() @MaxLength(60) actor?: string;
  @IsOptional() @IsString() @MaxLength(60) entity?: string;
  @IsOptional() @IsString() @MaxLength(80) action?: string;
  @IsOptional() @IsString() @MaxLength(80) entityId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @IsIn(['1']) sensitiveOnly?: string;
}
