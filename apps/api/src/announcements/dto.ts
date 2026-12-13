import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { ANNOUNCE_DEPARTMENTS, VOICE_AUTO_TYPES } from '@lc/shared';

export class AnnouncementDto {
  @IsIn(ANNOUNCE_DEPARTMENTS) department!: (typeof ANNOUNCE_DEPARTMENTS)[number];
  @IsString() @Length(1, 300) text!: string;
  /** Phát cả ở loa khu khách (sảnh, nhà hàng): câu không được có số tiền */
  @IsOptional() @IsBoolean() toGuestArea?: boolean;
  @IsOptional() @IsBoolean() urgent?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(3) repeatCount?: number;
  /** Hẹn giờ phát (ISO); bỏ trống = phát ngay */
  @IsOptional() @IsISO8601() scheduledAt?: string;
}

export class SpeakerPairDto {
  @IsString() @Matches(/^\d{6}$/, { message: 'Mã ghép là 6 chữ số hiện trên màn hình máy loa' }) code!: string;
  @IsString() @Length(1, 60) name!: string;
  @IsIn(['STAFF', 'GUEST']) area!: 'STAFF' | 'GUEST';
  @ArrayMinSize(1) @ArrayMaxSize(5) @IsIn(ANNOUNCE_DEPARTMENTS, { each: true }) departments!: (typeof ANNOUNCE_DEPARTMENTS)[number][];
}

export class SpeakerUpdateDto {
  @IsOptional() @IsString() @Length(1, 60) name?: string;
  @IsOptional() @IsIn(['STAFF', 'GUEST']) area?: 'STAFF' | 'GUEST';
  @IsOptional() @ArrayMinSize(1) @ArrayMaxSize(5) @IsIn(ANNOUNCE_DEPARTMENTS, { each: true }) departments?: (typeof ANNOUNCE_DEPARTMENTS)[number][];
}

export class VoiceRuleDto {
  @IsIn(VOICE_AUTO_TYPES) type!: (typeof VOICE_AUTO_TYPES)[number];
  @IsBoolean() enabled!: boolean;
}

// ---- máy loa (công khai, xác thực bằng khoá máy)
export class PairRequestDto {
  @IsOptional() @IsString() @Length(0, 300) userAgent?: string;
}

export class PairStatusDto {
  @IsString() @Length(32, 64) secret!: string;
}

export class HeartbeatDto {
  @IsOptional() @IsString() @Length(0, 120) voiceName?: string;
  @IsOptional() @IsBoolean() voiceOk?: boolean;
  @IsOptional() @IsString() @Length(0, 300) userAgent?: string;
}

export class AckDto {
  @IsString() @Length(36, 36) announcementId!: string;
  @IsBoolean() played!: boolean;
}
