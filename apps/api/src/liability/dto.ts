import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { LIABILITY_ADDENDUM_KINDS, LIABILITY_CATEGORIES, LIABILITY_SEVERITIES, LIABILITY_ZONES, WITNESS_ROLES } from '@lc/shared';

export class WitnessDto {
  @IsString() @MaxLength(120) name!: string;
  @IsIn(WITNESS_ROLES) role!: (typeof WITNESS_ROLES)[number];
  @IsOptional() @IsString() @MaxLength(120) contact?: string | null;
  @IsString() @MaxLength(4000) statement!: string;
}
export class CctvDto {
  @IsString() @MaxLength(80) camera!: string;
  @IsDateString() from!: string;
  @IsDateString() to!: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

/** Nháp hồ sơ: mọi trường đều để trống được, kiểm đủ khi nộp */
export class LiabilityDraftDto {
  @IsOptional() @IsUUID() reservationId?: string | null;
  @IsOptional() @IsDateString() occurredAt?: string;
  @IsOptional() @IsIn(LIABILITY_ZONES) zone?: string;
  @IsOptional() @IsString() @MaxLength(200) zoneDetail?: string | null;
  @IsOptional() @IsIn(LIABILITY_CATEGORIES) category?: string;
  @IsOptional() @IsIn(LIABILITY_SEVERITIES) severity?: string;
  @IsOptional() @IsString() @MaxLength(160) personName?: string;
  @IsOptional() @IsString() @MaxLength(8000) description?: string;
  @IsOptional() @IsBoolean() firstAidGiven?: boolean | null;
  @IsOptional() @IsString() @MaxLength(2000) firstAidDetail?: string | null;
  @IsOptional() @IsBoolean() medicalReferral?: boolean | null;
  @IsOptional() @IsString() @MaxLength(200) hospitalName?: string | null;
  @IsOptional() @IsBoolean() ambulanceCalled?: boolean;
  @IsOptional() @IsBoolean() policeNotified?: boolean;
  @IsOptional() @IsString() @MaxLength(200) policeRef?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => WitnessDto) witnesses?: WitnessDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => CctvDto) cctv?: CctvDto[];
  @IsOptional() @IsString() @MaxLength(500) noCctvReason?: string | null;
}

export class LiabilityAddendumDto {
  @IsIn(LIABILITY_ADDENDUM_KINDS.filter((k) => k !== 'ATTACHMENT')) kind!: string;
  @IsString() @MinLength(5) @MaxLength(8000) body!: string;
}

export class LiabilityListQuery {
  @IsOptional() @IsIn(['DRAFT', 'SUBMITTED']) status?: 'DRAFT' | 'SUBMITTED';
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
