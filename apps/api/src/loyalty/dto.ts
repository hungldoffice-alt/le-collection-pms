import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

class RateLine {
  @IsIn(['ROOMS', 'FB', 'SPA', 'OOD', 'MINIBAR', 'MISC']) usaliDept!: string;
  @IsInt() @Min(0) @Max(2000) rateBp!: number;
}
export class LoyaltyRatesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => RateLine) rates!: RateLine[];
}

export class MemberPhoneDto {
  @IsString() @MinLength(8) @MaxLength(20) phone!: string;
}

/** Phase 157: duyệt / từ chối điểm bị giữ vì vượt trần ngày */
export class VelocityDecideDto {
  @IsString() @MinLength(5) @MaxLength(500) note!: string;
}
