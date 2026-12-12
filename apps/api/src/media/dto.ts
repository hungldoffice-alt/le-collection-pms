import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { MEDIA_CATEGORIES, MEDIA_PRIVATE } from '@lc/shared';

const STAFF_CATEGORIES = MEDIA_CATEGORIES.filter((c) => !MEDIA_PRIVATE.includes(c));

export class MediaUploadDto {
  @IsIn(STAFF_CATEGORIES) category!: (typeof STAFF_CATEGORIES)[number];
  @IsOptional() @IsUUID() roomTypeId?: string;
  @IsOptional() @IsString() @Length(1, 200) title?: string;
  @IsOptional() @IsString() @Length(1, 300) altText?: string;
}

export class MediaUpdateDto {
  @IsOptional() @IsString() @Length(0, 200) title?: string;
  @IsOptional() @IsString() @Length(0, 300) altText?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(9999) sortOrder?: number;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() roomTypeId?: string | null;
}

export class MediaReviewDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @ValidateIf((o: MediaReviewDto) => o.decision === 'REJECT') @IsString() @Length(5, 300) reason?: string;
}

export class MediaListQuery {
  @IsOptional() @IsIn(STAFF_CATEGORIES) category?: string;
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED']) status?: string;
  @IsOptional() @IsUUID() roomTypeId?: string;
}
