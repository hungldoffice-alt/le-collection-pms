import { GuestRequestStatus } from '@lc/db';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CONCIERGE_PRESETS } from '@lc/shared';

export class GuestRequestDto {
  @IsIn(CONCIERGE_PRESETS.map((p) => p.code), { message: 'Yêu cầu không hợp lệ' }) preset: string;
  @IsOptional() @IsString() @MaxLength(500) message?: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Giờ dạng HH:MM' }) preferredTime?: string;
  @IsOptional() @IsIn(['vi', 'en']) language?: 'vi' | 'en';
}

export class FeedbackDto {
  @IsInt() @Min(1) @Max(5) rating: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class RequestStatusDto {
  @IsIn([GuestRequestStatus.ACKNOWLEDGED, GuestRequestStatus.DONE, GuestRequestStatus.CANCELLED]) status: GuestRequestStatus;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class HandleFeedbackDto {
  @IsString() @MinLength(3) @MaxLength(500) note: string;
}

export class RequestListQuery {
  @IsOptional() @IsIn(['open', 'all']) status?: 'open' | 'all';
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
}

export class FeedbackListQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to: string;
  @IsOptional() @IsIn(['1', 'true']) attention?: string;
}

export class SlaReportQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to: string;
}
