import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class QaTemplateItemDto {
  @IsString() @MaxLength(20) zone!: string;
  @Matches(/^[A-Z0-9_-]{1,12}$/, { message: 'Mã tiêu chí viết hoa, không dấu (vd L1)' }) code!: string;
  @IsString() @MinLength(5) @MaxLength(200) label!: string;
  @IsInt() @Min(1) @Max(10) weight!: number;
  @IsOptional() @IsBoolean() photoRequired?: boolean;
}
export class QaTemplateDto {
  @Matches(/^[A-Z0-9-]{2,30}$/, { message: 'Mã bộ tiêu chuẩn viết hoa, không dấu (vd LC-BRAND-2)' }) code!: string;
  @IsString() @MinLength(3) @MaxLength(120) name!: string;
  @IsOptional() @IsUUID() replacesId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => QaTemplateItemDto) items!: QaTemplateItemDto[];
}
export class QaStartDto {
  @IsUUID() templateId!: string;
  @IsOptional() @Matches(DATE) auditDate?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class QaScoreItemDto {
  @IsUUID() id!: string;
  @IsOptional() @ValidateIf((o) => o.score !== null) @IsInt() @Min(0) @Max(100) score?: number | null;
  @IsOptional() @IsBoolean() notApplicable?: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @ValidateIf((o) => o.photoId !== null) @IsUUID() photoId?: string | null;
}
export class QaScoreDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => QaScoreItemDto) items!: QaScoreItemDto[];
}
export class CapaResolveDto {
  @IsString() @MinLength(10, { message: 'Nguyên nhân gốc ít nhất 10 ký tự' }) @MaxLength(1000) rootCause!: string;
  @IsString() @MinLength(10, { message: 'Cách khắc phục ít nhất 10 ký tự' }) @MaxLength(1000) correctiveAction!: string;
  @IsString() @MinLength(10, { message: 'Cách phòng ngừa ít nhất 10 ký tự' }) @MaxLength(1000) preventiveAction!: string;
  @IsUUID() evidencePhotoId!: string;
}
export class CapaReopenDto {
  @IsString() @MinLength(10, { message: 'Ghi lý do chưa đạt (ít nhất 10 ký tự)' }) @MaxLength(500) note!: string;
}
