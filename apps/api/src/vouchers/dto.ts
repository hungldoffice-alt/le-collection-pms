import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';

const MONEY = /^\d{1,13}$/;
export const SALE_METHODS = ['CASH', 'CARD', 'BANK_TRANSFER', 'EWALLET', 'VIETQR'] as const;

export class SaleTender {
  @IsIn(SALE_METHODS) method: (typeof SALE_METHODS)[number];
  @Matches(MONEY, { message: 'amount là số nguyên VND' }) amount: string;
  @IsOptional() @IsString() @MaxLength(80) reference?: string;
}

/** Bán phiếu quà tặng: mệnh giá, hạn dùng (mặc định 12 tháng), người mua, thanh toán đủ mệnh giá */
export class SellVoucherDto {
  @Matches(MONEY, { message: 'faceValue là số nguyên VND' }) faceValue: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) expiresOn?: string;
  @IsOptional() @IsString() @MaxLength(120) buyerName?: string;
  @IsOptional() @IsString() @MaxLength(120) recipient?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => SaleTender) payments: SaleTender[];
}

export class VoidVoucherDto {
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
}
