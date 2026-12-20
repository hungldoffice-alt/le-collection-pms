import { IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export class CreatePaymentRequestDto {
  @IsOptional() @Matches(/^\d{1,15}$/, { message: 'amount phải là số nguyên VND dương' }) amount?: string;
  /** Ngân hàng nhận (VCB, BIDV…): bỏ trống = tài khoản mặc định của cơ sở */
  @IsOptional() @Matches(/^[A-Za-z]{2,10}$/) bankCode?: string;
}

export class CreatePaymentAccountDto {
  @Matches(/^[A-Za-z]{2,10}$/, { message: 'Mã ngân hàng: VCB, BIDV…' }) bankCode: string;
  @Matches(/^\d{6,19}$/, { message: 'Số tài khoản chỉ gồm 6-19 chữ số' }) accountNo: string;
  @IsString() @MinLength(3) @MaxLength(80) accountName: string;
  @IsOptional() @Matches(/^LC[A-Za-z]{2,6}$/, { message: 'Tiền tố: LC + 2-6 chữ (vd LCVCB)' }) memoPrefix?: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

export class UpdatePaymentAccountDto {
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsBoolean() isDefault?: boolean;
  @IsOptional() @IsString() @MinLength(3) @MaxLength(80) accountName?: string;
}

export class ManualMatchDto {
  @IsUUID() folioId: string;
}
