import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class LinenItemDto {
  @IsString() @Matches(/^[A-Z0-9_.-]{2,30}$/, { message: 'Mã đồ vải: chữ in hoa, số, dấu - _ . (2–30 ký tự)' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class SendLine {
  @IsUUID() itemId!: string;
  @IsInt() @Min(1) @Max(100000) sentQty!: number;
}
export class DispatchDto {
  @IsString() @MinLength(2) @MaxLength(120) counterpart!: string;
  /** Phase 109: giặt ở xưởng của cơ sở chị em: chọn cơ sở đó để cuối tháng tự lập hoá đơn nội bộ */
  @IsOptional() @IsString() @MaxLength(40) counterpartPropertyId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => SendLine) lines!: SendLine[];
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class ReceiveLine {
  @IsUUID() itemId!: string;
  @IsInt() @Min(0) @Max(100000) receivedCleanQty!: number;
  @IsInt() @Min(0) @Max(100000) damagedQty!: number;
}
export class ReceiveDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReceiveLine) lines!: ReceiveLine[];
  /** bắt buộc khi thiếu hoặc nhận nhiều hơn gửi */
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
