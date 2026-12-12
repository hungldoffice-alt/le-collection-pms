import { IsArray, ArrayMaxSize, IsBoolean, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const MONEY = /^\d{1,13}$/;

export class FeasibilityDto {
  @IsInt() @Min(1) @Max(2000) rooms!: number;
  /** Bỏ trống thì lấy số bình quân của chuỗi (12 tháng gần nhất) */
  @IsOptional() @Matches(MONEY) adr?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1) occupancy?: number;
  @IsOptional() @IsInt() @Min(0) @Max(36) rampMonths?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(3) otherRevenuePct?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1) directCostPct?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1) commissionPct?: number;
  @IsOptional() @Matches(MONEY) fixedMonthly?: string;
  @Matches(MONEY) capex!: string;
  @IsOptional() @IsInt() @Min(12) @Max(120) months?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(9) @IsNumber({}, { each: true }) adrFactors?: number[];
  @IsOptional() @IsArray() @ArrayMaxSize(9) @IsNumber({}, { each: true }) occupancies?: number[];
}

export class BrandFeeRuleDto {
  @IsInt() @Min(0) @Max(2000) royaltyBp!: number;
  @IsInt() @Min(0) @Max(2000) marketingBp!: number;
  @IsOptional() @Matches(MONEY) marketingPerKey?: string;
  @IsOptional() @Matches(MONEY) techPerKey?: string;
  @IsOptional() @IsInt() @Min(0) @Max(2000) mgmtBp?: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom!: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class MonthQuery {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Tháng dạng YYYY-MM' }) month!: string;
  @IsOptional() @Matches(/^(csv|xlsx)$/) format?: 'csv' | 'xlsx';
}
