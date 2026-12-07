import { HousekeepingStatus } from '@lc/db';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SetHkStatusDto {
  @IsEnum(HousekeepingStatus) status: HousekeepingStatus;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class AssignDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID('all', { each: true }) roomIds: string[];
  /** null = bỏ phân công */
  @ValidateIf((o) => o.userId !== null) @IsUUID() userId: string | null;
}

export class OutOfOrderDto {
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsString() @MinLength(3) @MaxLength(500) reason: string;
}
