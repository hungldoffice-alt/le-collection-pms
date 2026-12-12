import { MessageChannel, MessageKind, MessageStatus } from '@lc/db';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class SurveyDto {
  @IsInt() @Min(1) @Max(5) rating: number;
  @IsOptional() @IsInt() @Min(0) @Max(10) recommend?: number;
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class OutboxQuery {
  @IsOptional() @IsIn(Object.values(MessageStatus)) status?: MessageStatus;
  @IsOptional() @IsIn(Object.values(MessageKind)) kind?: MessageKind;
}

export class SurveyQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to: string;
  @IsOptional() @IsIn(['1', 'true']) attention?: string;
}

export class HandleSurveyDto {
  @IsString() @MinLength(3) @MaxLength(500) note: string;
}

export class TemplateDto {
  @IsOptional() @IsString() @MaxLength(120) providerTemplate?: string;
  @IsOptional() @IsString() @MaxLength(200) subject?: string;
  @IsOptional() @IsString() @MaxLength(5000) body?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateTemplateDto extends TemplateDto {
  @IsIn(Object.values(MessageKind)) kind: MessageKind;
  @IsIn(Object.values(MessageChannel)) channel: MessageChannel;
  @IsIn(['vi', 'en']) language: 'vi' | 'en';
  @IsString() @MinLength(1) propertyId: string;
}

/** Phase 30: liên kết đánh giá công khai của cơ sở (mỗi kênh một URL https) */
export class ReviewLinksDto {
  @IsOptional() @IsString() @MaxLength(300) @Matches(/^https:\/\/\S+$/) google?: string;
  @IsOptional() @IsString() @MaxLength(300) @Matches(/^https:\/\/\S+$/) tripadvisor?: string;
  @IsOptional() @IsString() @MaxLength(300) @Matches(/^https:\/\/\S+$/) booking?: string;
  @IsOptional() @IsString() @MaxLength(300) @Matches(/^https:\/\/\S+$/) agoda?: string;
  @IsOptional() @IsString() @MaxLength(300) @Matches(/^https:\/\/\S+$/) expedia?: string;
}
