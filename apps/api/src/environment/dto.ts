import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { HAZ_CATEGORIES, HAZ_CODE_RE, WW_COLUMNS, WW_PLANT_KINDS, WW_STANDARDS } from '@lc/shared';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const num = { maxDecimalPlaces: 2 };

export class PlantDto {
  @IsString() @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã trạm 2–20 ký tự: chữ in hoa, số, gạch' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsIn(WW_PLANT_KINDS) kind!: (typeof WW_PLANT_KINDS)[number];
  @IsIn(WW_STANDARDS) standard!: (typeof WW_STANDARDS)[number];
  @IsOptional() @IsIn(WW_COLUMNS) column?: (typeof WW_COLUMNS)[number] | null;
  @IsOptional() @IsNumber(num) @Min(0.1) @Max(1_000_000) designCapacityM3?: number | null;
  @IsOptional() @IsString() @MaxLength(120) permitRef?: string | null;
  @IsOptional() @IsNumber(num) @Min(0) @Max(14) phMin?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) @Max(14) phMax?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) bod5Max?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) codMax?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) tssMax?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) nh4Max?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) totalNMax?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) totalPMax?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 0 }) @Min(0) coliformMax?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) oilGreaseMax?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ChemicalDto {
  @IsString() @MinLength(1) @MaxLength(80) name!: string;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(1_000_000) qty!: number;
  @IsString() @MaxLength(10) unit!: string;
}

export class WwLogDto {
  @Matches(DATE) logDate!: string;
  @IsNumber(num) @Min(0) @Max(1_000_000) dischargeM3!: number;
  @IsOptional() @IsNumber(num) @Min(0) @Max(14) influentPh?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) @Max(14) effluentPh?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) bod5?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) cod?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) tss?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) nh4?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) totalN?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) totalP?: number | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 0 }) @Min(0) coliform?: number | null;
  @IsOptional() @IsNumber(num) @Min(0) oilGrease?: number | null;
  @IsOptional() @IsString() @MaxLength(80) labRef?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => ChemicalDto) chemicals?: ChemicalDto[];
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  /** Ghi bản sửa cho bản gốc cùng ngày (bản gốc không sửa, không xoá) */
  @IsOptional() @IsUUID() correctsId?: string;
  @IsOptional() @IsString() @MinLength(10) @MaxLength(500) correctionReason?: string;
}

export class ResolveExceedanceDto {
  @IsString() @MinLength(10) @MaxLength(2000) correctiveAction!: string;
}

export class HazardousDto {
  @IsIn(HAZ_CATEGORIES) category!: (typeof HAZ_CATEGORIES)[number];
  @IsString() @Matches(HAZ_CODE_RE, { message: 'Mã CTNH dạng "16 01 06" (theo Phụ lục III Thông tư 02/2022/TT-BTNMT)' }) wasteCode!: string;
  @IsString() @MinLength(3) @MaxLength(300) description!: string;
  @IsNumber(num) @Min(0.01) @Max(1_000_000) quantityKg!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 0 }) @Min(1) @Max(1_000_000) unitCount?: number | null;
  @Matches(DATE) storedFrom!: string;
  @IsOptional() @IsString() @MaxLength(200) storageLocation?: string | null;
}

export class HazTransferDto {
  @Matches(DATE) transferDate!: string;
  @IsString() @MinLength(2) @MaxLength(200) collectorName!: string;
  @IsString() @MinLength(2) @MaxLength(80) collectorLicenseNo!: string;
  @IsString() @MinLength(2) @MaxLength(80) manifestNo!: string;
}

export class HazReturnedDto {
  @Matches(DATE) returnedCopyAt!: string;
}

export class HazVoidDto {
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
}

export class EnvLogQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: string;
}
