import { EmploymentStatus } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreateEmployeeDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã nhân viên chỉ gồm chữ in hoa, số, - _' }) code: string;
  @IsString() @MinLength(2) @MaxLength(120) fullName: string;
  @IsString() @MinLength(2) @MaxLength(30) department: string;
  @IsString() @MinLength(2) @MaxLength(60) position: string;
  @Matches(/^[A-Z0-9]{1,10}$/) gradeCode: string;
  @Matches(DATE) startDate: string;
  @IsOptional() @Matches(/^[0-9+ ]{8,15}$/, { message: 'Số điện thoại không hợp lệ' }) phone?: string;
  @IsOptional() @IsUUID() userId?: string;
}

export class UpdateEmployeeDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) fullName?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(30) department?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) position?: string;
  @IsOptional() @Matches(/^[A-Z0-9]{1,10}$/) gradeCode?: string;
  @IsOptional() @IsEnum(EmploymentStatus) status?: EmploymentStatus;
  @IsOptional() @Matches(DATE) endDate?: string;
  @IsOptional() @Matches(/^[0-9+ ]{8,15}$/) phone?: string;
}

export class CreatePeriodDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month dạng YYYY-MM' }) month: string;
  /** Phần trăm giữ lại trước khi chia (quỹ đền bù hư hỏng, dự phòng…) */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) retainPct?: number;
}

export class EntryInputDto {
  @IsUUID() employeeId: string;
  /** Ngày công, bước 0,5 */
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(31) workDays: number;
  /** KPI phần trăm: 100 = đạt chuẩn, tối đa 200 */
  @IsInt() @Min(0) @Max(200) kpiPct: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class UpdateEntriesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => EntryInputDto) entries: EntryInputDto[];
}
