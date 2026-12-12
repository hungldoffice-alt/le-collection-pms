import { ReviewSource } from '@lc/db';
import { IsIn, IsISO8601, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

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
