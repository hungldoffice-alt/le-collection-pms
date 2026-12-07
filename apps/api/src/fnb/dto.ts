import { FnbSettlement, OutletKind } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

const MONEY = /^\d{1,12}$/;
export const FNB_DEPARTMENTS = ['FB_FOOD', 'FB_BEVERAGE', 'FB_ALCOHOL'] as const;

export class CreateOutletDto {
  @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'code chỉ gồm chữ in hoa, số, gạch dưới' }) code: string;
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @IsEnum(OutletKind) kind?: OutletKind;
}

export class CreateMenuItemDto {
  @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'code chỉ gồm chữ in hoa, số, gạch dưới' }) code: string;
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsString() @MinLength(2) @MaxLength(40) category: string;
  @IsIn(FNB_DEPARTMENTS) department: string;
  @Matches(MONEY, { message: 'price là số nguyên VND' }) price: string;
}

export class UpdateMenuItemDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(40) category?: string;
  @IsOptional() @IsIn(FNB_DEPARTMENTS) department?: string;
  @IsOptional() @Matches(MONEY, { message: 'price là số nguyên VND' }) price?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class OpenCheckDto {
  @IsOptional() @IsUUID() tableId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(200) covers?: number;
  @IsOptional() @IsString() @MaxLength(120) guestName?: string;
  /** Khách đang lưu trú: để ghi tiền vào phòng khi tính tiền */
  @IsOptional() @IsUUID() reservationId?: string;
}

export class OrderLineDto {
  @IsUUID() menuItemId: string;
  @IsInt() @Min(1) @Max(99) quantity: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class AddItemsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => OrderLineDto) items: OrderLineDto[];
}

export class VoidDto {
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
}

export class DiscountDto {
  @IsInt() @Min(0) @Max(50) pct: number;
  @ValidateIf((o) => o.pct > 0) @IsString() @MinLength(3) @MaxLength(120) note?: string;
}

export class TransferDto {
  @IsUUID() tableId: string;
}

export class SettleDto {
  @IsEnum(FnbSettlement) settlement: FnbSettlement;
  @IsOptional() @IsUUID() reservationId?: string;
}
