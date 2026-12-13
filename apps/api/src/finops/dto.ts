import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const VND = /^\d{1,13}$/;
export const FINOPS_CATEGORIES = ['STORAGE', 'BACKUP', 'COMPUTE', 'DATABASE', 'NETWORK', 'OTHER'] as const;

export class FinopsMonthQuery {
  @IsOptional() @Matches(MONTH) month?: string;
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: string;
}
export class FinopsCostDto {
  @Matches(MONTH) month!: string;
  @IsIn(FINOPS_CATEGORIES as unknown as string[]) category!: string;
  @IsString() @MinLength(2) @MaxLength(80) vendor!: string;
  /** VND, gồm VAT nếu không khấu trừ được */
  @Matches(VND) amount!: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class FinopsVoidDto {
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
}
