import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

const KINDS = ['FIRE_EXTINGUISHER', 'SMOKE_DETECTOR', 'FIRE_ALARM', 'EMERGENCY_LIGHT', 'GENERATOR', 'POOL', 'OTHER'] as const;
const FREQS = ['SHIFT', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;

export class CheckpointDto {
  @IsString() @Matches(/^[A-Z0-9][A-Z0-9_-]{0,29}$/, { message: 'Mã điểm: chữ in hoa, số, gạch; tối đa 30 ký tự' }) code!: string;
  @IsString() @Length(2, 120) name!: string;
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  @IsOptional() @IsString() @Length(0, 200) location?: string;
  @IsOptional() @IsIn(FREQS) frequency?: (typeof FREQS)[number];
  @IsOptional() @IsBoolean() requiresPhoto?: boolean;
}

export class CheckpointUpdateDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @Length(0, 200) location?: string;
  @IsOptional() @IsIn(FREQS) frequency?: (typeof FREQS)[number];
  @IsOptional() @IsBoolean() requiresPhoto?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ReadingsDto {
  @IsOptional() @IsNumber() @Min(0) @Max(14) ph?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(20) chlorinePpm?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) fuelPct?: number;
  @IsOptional() @IsBoolean() pressureOk?: boolean;
}

export class InspectionLogDto {
  @IsIn(['OK', 'ABNORMAL']) result!: 'OK' | 'ABNORMAL';
  @IsOptional() @IsUUID() photoAssetId?: string;
  @IsOptional() @IsObject() @ValidateNested() @Type(() => ReadingsDto) readings?: ReadingsDto;
  /** mục trong danh sách kiểm KHÔNG đạt */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @Length(1, 200, { each: true }) failedItems?: string[];
  @IsOptional() @IsString() @Length(0, 500) notes?: string;
}

export class AlertAckDto {
  @IsString() @Length(5, 500) note!: string;
}

export class InspectionLogQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsUUID() checkpointId?: string;
  @IsOptional() @IsIn(['OK', 'ABNORMAL']) result?: string;
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: string;
}
