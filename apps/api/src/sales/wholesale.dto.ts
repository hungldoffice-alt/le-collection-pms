import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class RebateTierDto {
  @IsInt() @Min(1) @Max(1_000_000) minRoomNights!: number;
  /** 100 = 1%, tối đa 30% */
  @IsInt() @Min(0) @Max(3000) rebateBp!: number;
}

/** Điều khoản đoàn và thưởng sản lượng của hợp đồng đại lý */
export class WholesaleTermsDto {
  /** 1 phòng-đêm miễn phí cho mỗi N phòng-đêm trả tiền (trống = không có FOC) */
  @IsOptional() @IsInt() @Min(2) @Max(100) focPerPaid?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(1000) focMaxPerGroup?: number | null;
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => RebateTierDto) tiers!: RebateTierDto[];
}

export class FocGrantDto {
  @IsUUID() reservationRoomId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @Matches(DATE, { each: true }) nights!: string[];
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export class FocRevokeDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export class ProductionYearQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(2020) @Max(2100) year?: number;
}

export class RebateAccrueDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) period!: string;
}
