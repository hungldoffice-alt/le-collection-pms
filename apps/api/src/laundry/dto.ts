import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

export class LinenItemDto {
  @IsString() @Matches(/^[A-Z0-9_.-]{2,30}$/, { message: 'Mã đồ vải: chữ in hoa, số, dấu - _ . (2–30 ký tự)' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Phase 130: số cái mỗi phòng một lượt (0 = không theo dõi định mức), định mức % (300 = 3,0 lần), đơn giá, số lần giặt dự kiến */
  @IsOptional() @IsInt() @Min(0) @Max(50) perRoomQty?: number;
  @IsOptional() @IsInt() @Min(100) @Max(1000) parPct?: number;
  @IsOptional() @ValidateIf((_, v) => v !== null && v !== '') @Matches(/^\d{1,12}$/, { message: 'Đơn giá là số nguyên VND' }) unitCost?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(2000) expectedLifeCycles?: number;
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
  /** Phase 130: đồ còn vết bẩn xưởng giữ lại giặt lại */
  @IsOptional() @IsInt() @Min(0) @Max(100000) rewashQty?: number;
}
export class ReceiveDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReceiveLine) lines!: ReceiveLine[];
  /** bắt buộc khi thiếu hoặc nhận nhiều hơn gửi */
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** Phase 130: nhập kho đồ vải (kiểm đếm đầu kỳ, mua mới) */
export class LinenStockInDto {
  @IsUUID() itemId!: string;
  @IsInt() @Min(1) @Max(100000) qty!: number;
  @IsIn(['OPENING', 'PURCHASE']) kind!: 'OPENING' | 'PURCHASE';
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

/** Phase 130: ghi hỏng / mất (quản lý), có lý do */
export class LinenWriteOffDto {
  @IsUUID() itemId!: string;
  @IsInt() @Min(1) @Max(100000) qty!: number;
  @IsIn(['ON_PROPERTY_CLEAN', 'AT_LAUNDRY_PLANT', 'IN_TRANSIT']) state!: 'ON_PROPERTY_CLEAN' | 'AT_LAUNDRY_PLANT' | 'IN_TRANSIT';
  @IsIn(['DISCARD', 'LOST']) kind!: 'DISCARD' | 'LOST';
  @IsString() @MinLength(10) @MaxLength(300) reason!: string;
}

/** Phase 130: kiểm đếm đồ vải tại cơ sở, ghi chênh lệch */
export class LinenCountDto {
  @IsUUID() itemId!: string;
  @IsInt() @Min(0) @Max(100000) counted!: number;
  @IsString() @MinLength(10) @MaxLength(300) reason!: string;
}
