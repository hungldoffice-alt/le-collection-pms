import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsISO8601, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';

export class LockEventDto {
  @IsString() @MinLength(1) @MaxLength(20) roomNumber!: string;
  /** Giờ mở khoá ISO 8601 (có múi giờ, vd 2026-12-12T23:15:00+07:00) */
  @IsISO8601() occurredAt!: string;
  @IsOptional() @IsIn(['GUEST', 'STAFF', 'MASTER', 'UNKNOWN']) cardKind?: 'GUEST' | 'STAFF' | 'MASTER' | 'UNKNOWN';
  /** Mã thẻ / mã người dùng bên hệ thống khoá (không phải mã PIN) */
  @IsOptional() @IsString() @MaxLength(80) credentialRef?: string;
  /** Mã sự kiện bên hệ thống khoá để chống nhập trùng */
  @IsOptional() @IsString() @MaxLength(120) dedupeKey?: string;
}

export class LockImportDto {
  @IsIn(['API', 'CSV', 'MANUAL']) source!: 'API' | 'CSV' | 'MANUAL';
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => LockEventDto) events!: LockEventDto[];
}

export class FoundUsedDto {
  @IsString() @MinLength(10, { message: 'Mô tả dấu hiệu ít nhất 10 ký tự' }) @MaxLength(500) note!: string;
}

export class ClearSignalDto {
  @IsString() @MinLength(10, { message: 'Giải trình ít nhất 10 ký tự' }) @MaxLength(500) note!: string;
}

export class SignalListQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(['0', '1']) open?: string;
}
