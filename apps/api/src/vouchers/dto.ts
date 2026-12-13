import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { VOUCHER_KINDS } from '@lc/shared';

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
  /** Phase 150: phiếu giá trị (mặc định) hoặc gói dịch vụ dùng một lần */
  @IsOptional() @IsIn(VOUCHER_KINDS) kind?: (typeof VOUCHER_KINDS)[number];
  @IsOptional() @IsString() @MaxLength(120) serviceName?: string;
  /** cơ sở dùng được phiếu; bỏ trống = mọi cơ sở cùng pháp nhân */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) participatingPropertyIds?: string[];
}

/** Phase 150: khôi phục phiếu đã hết hạn (đảo bút toán thu nhập), hạn mới sau ngày kinh doanh */
export class ReinstateVoucherDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) expiresOn: string;
  @IsString() @MinLength(10) @MaxLength(300) reason: string;
}

export class VoidVoucherDto {
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
}
