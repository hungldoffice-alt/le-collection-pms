import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { AFFILIATE_COMMISSION_STATUSES, AFFILIATE_KINDS } from '@lc/shared';

export class AffiliateDto {
  @IsString() @Matches(/^[A-Za-z0-9_\- ]{3,30}$/, { message: 'Mã giới thiệu 3–30 ký tự: chữ, số, gạch' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(160) name!: string;
  @IsIn(AFFILIATE_KINDS) kind!: (typeof AFFILIATE_KINDS)[number];
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string | null;
  @IsInt() @Min(0) @Max(3000) commissionBp!: number;
  @IsOptional() @IsString() @Matches(/^[0-9]{10}([0-9]{2}|-[0-9]{3})?$/, { message: 'Mã số thuế 10, 12 số (hoặc 10 số -xxx)' }) taxCode?: string | null;
  @IsOptional() @IsBoolean() isResident?: boolean;
  @IsOptional() @IsBoolean() isEmployee?: boolean;
  @IsOptional() @IsString() @MaxLength(160) contact?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class AffiliateUpdateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) name?: string;
  @IsOptional() @IsInt() @Min(0) @Max(3000) commissionBp?: number;
  @IsOptional() @IsString() @Matches(/^[0-9]{10}([0-9]{2}|-[0-9]{3})?$/, { message: 'Mã số thuế 10, 12 số (hoặc 10 số -xxx)' }) taxCode?: string | null;
  @IsOptional() @IsBoolean() isResident?: boolean;
  @IsOptional() @IsBoolean() isEmployee?: boolean;
  @IsOptional() @IsString() @MaxLength(160) contact?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class AffiliateCommissionQuery {
  @IsOptional() @IsIn(AFFILIATE_COMMISSION_STATUSES) status?: (typeof AFFILIATE_COMMISSION_STATUSES)[number];
  @IsOptional() @IsUUID() affiliateId?: string;
}

export class AffiliatePayoutDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID('4', { each: true }) commissionIds!: string[];
  @IsString() @MinLength(2) @MaxLength(60) paidRef!: string;
}

export class VoidCommissionDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export class WithholdingQuery {
  @IsString() @Matches(/^\d{4}-\d{2}$/) month!: string;
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: string;
}
