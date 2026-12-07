import { PaymentMethod } from '@lc/db';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min, MinLength } from 'class-validator';
import { DEPARTMENTS } from '@lc/shared';

export class PostChargeDto {
  @IsIn(Object.keys(DEPARTMENTS)) department: string;
  /** Số tiền khách trả (đã gồm phí phục vụ và VAT), VND nguyên dạng chuỗi */
  @Matches(/^\d{1,15}$/, { message: 'gross phải là số nguyên VND dương' }) gross: string;
  @IsString() @MinLength(1) description: string;
  @IsOptional() @IsInt() @Min(1) @Max(999) quantity?: number;
}

export class RebateDto {
  @IsString() @MinLength(3) reason: string;
  /** Bỏ trống = hoàn toàn bộ dòng */
  @IsOptional() @Matches(/^\d{1,15}$/) amount?: string;
}

export class PaymentDto {
  @IsEnum(PaymentMethod) method: PaymentMethod;
  /** Số nguyên VND; âm = hoàn tiền */
  @Matches(/^-?\d{1,15}$/, { message: 'amount phải là số nguyên VND' }) amount: string;
  @IsOptional() @IsString() reference?: string;
  /** CITY_LEDGER: đối tác nhận công nợ; bỏ trống = đối tác của đặt phòng */
  @IsOptional() @IsUUID() agentId?: string;
}
