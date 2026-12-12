import { IsBoolean, IsDateString, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CampaignDto {
  /** = utm_campaign trên đường dẫn quảng cáo (viết thường, chữ số - _ .) */
  @Matches(/^[A-Za-z0-9_.-]{2,60}$/, { message: 'Mã chiến dịch: chữ, số, - _ . (2–60 ký tự), trùng utm_campaign' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  /** Bỏ trống = chiến dịch chung cả chuỗi */
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
  @IsOptional() @IsString() @MaxLength(60) channel?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
}

export class CampaignPatchDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(60) channel?: string;
  @IsOptional() @IsDateString() endDate?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class SpendDto {
  @IsDateString() spendDate!: string;
  @Matches(/^[1-9]\d{0,11}$/, { message: 'Số tiền là số nguyên VND lớn hơn 0' }) amount!: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
