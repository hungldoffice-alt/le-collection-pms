import { Type } from 'class-transformer';
import { ReviewSource } from '@lc/db';
import { REPUTATION_TOPICS } from '@lc/shared';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

export class CreateReviewDto {
  @IsIn(Object.values(ReviewSource)) source: ReviewSource;
  @IsOptional() @IsString() @MaxLength(120) externalId?: string;
  @IsNumber() @Min(0) @Max(10) rating: number;
  /** Thang điểm của kênh: 5 (Google, Tripadvisor, Airbnb) hoặc 10 (Booking, Agoda, Expedia, Traveloka) */
  @IsIn([5, 10]) scale: 5 | 10;
  @IsOptional() @IsIn(['vi', 'en', 'ko', 'zh', 'ru', 'ja', 'fr', 'de', 'other']) language?: string;
  @IsOptional() @IsString() @MaxLength(300) title?: string;
  @IsString() @MinLength(1) @MaxLength(8000) body: string;
  @IsOptional() @IsString() @MaxLength(120) reviewerName?: string;
  @IsISO8601() reviewedAt: string;
  /** Phase 142: chủ đề người ghi chọn (bỏ trống = máy phân theo từ khoá); mã đặt phòng PMS hoặc mã booking của kênh */
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsIn(REPUTATION_TOPICS, { each: true }) topics?: string[];
  @IsOptional() @IsString() @MaxLength(60) reservationRef?: string;
}

export const OUTREACH_CHANNELS = ['PHONE', 'ZALO', 'EMAIL', 'IN_PERSON', 'OTA_MESSAGE', 'OTHER'] as const;
export class OutreachDto {
  @IsIn(OUTREACH_CHANNELS) channel: string;
  @IsString() @MinLength(5) @MaxLength(1000) note: string;
}
export class ResolveDto {
  @IsString() @MinLength(10) @MaxLength(1000) note: string;
}
export class TagDto {
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(60) reservationRef?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsIn(REPUTATION_TOPICS, { each: true }) topics?: string[];
}
export class ImportReviewsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => CreateReviewDto) rows: CreateReviewDto[];
}
export class HubQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(7) @Max(365) days?: number;
}

export class ResponseDto {
  @IsString() @MinLength(10) @MaxLength(4000) draft: string;
}

export class ReasonDto {
  @IsString() @MinLength(5) @MaxLength(500) reason: string;
}

export class ReviewListQuery {
  @IsOptional() @IsIn(['NONE', 'DRAFT', 'PENDING_MANAGER_APPROVAL', 'APPROVED', 'PUBLISHED', 'REJECTED']) status?: string;
  @IsOptional() @IsIn(Object.values(ReviewSource)) source?: ReviewSource;
}
