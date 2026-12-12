import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Gender, IdDocType } from '@lc/db';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class OccupantInput {
  @IsOptional() @IsUUID() roomId?: string;
  @IsOptional() @IsBoolean() isPrimary?: boolean;
  @IsString() @MinLength(2) @MaxLength(120) fullName: string;
  @IsOptional() @IsEnum(Gender) gender?: Gender;
  @IsOptional() @Matches(DATE, { message: 'dateOfBirth dạng YYYY-MM-DD' }) dateOfBirth?: string;
  @Matches(/^[A-Z]{2}$/, { message: 'nationality là mã quốc gia 2 chữ cái (VN, US, KR…)' }) nationality: string;
  @IsOptional() @IsEnum(IdDocType) idType?: IdDocType;
  @IsOptional() @IsString() @MaxLength(30) idNumber?: string;
  @IsOptional() @IsString() @MaxLength(250) address?: string;
  @IsOptional() @IsString() @MaxLength(40) visaType?: string;
  @IsOptional() @Matches(DATE) entryDate?: string;
  @IsOptional() @IsString() @MaxLength(80) entryPort?: string;
}

export class SetOccupantsDto {
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => OccupantInput) occupants: OccupantInput[];
}

export class DeclareDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) occupantIds: string[];
}

export class ResidenceQuery {
  @Matches(DATE) date: string;
}

export class ResidenceCsvQuery extends ResidenceQuery {
  @IsIn(['VN', 'FOREIGN']) kind: 'VN' | 'FOREIGN';
  @IsOptional() @IsIn(['0', '1']) pending?: '0' | '1';
}

export class GuestSearchQuery {
  @IsString() @MinLength(2) q: string;
}

export class AnonymizeDto {
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
}

export class ConsentDto {
  @IsBoolean() consent: boolean;
}

export class RetentionDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(6) @Max(240) months?: number;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class PrivacyRequestDto {
  @IsUUID() guestId: string;
  @IsIn(['ERASURE', 'ACCESS', 'WITHDRAW_CONSENT']) kind: 'ERASURE' | 'ACCESS' | 'WITHDRAW_CONSENT';
  @IsIn(['EMAIL', 'PHONE', 'FRONT_DESK', 'LETTER', 'WEB']) channel: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** thời điểm khách gửi (ISO), mặc định bây giờ */
  @IsOptional() @IsString() @MaxLength(40) requestedAt?: string;
}

export class PrivacyRequestQuery {
  @IsOptional() @IsIn(['OPEN', 'DONE', 'REJECTED']) status?: 'OPEN' | 'DONE' | 'REJECTED';
}

export class PrivacyResolveDto {
  @IsString() @MinLength(5) @MaxLength(500) resultNote: string;
}
