import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { BLUEPRINT_GROUPS, type BlueprintGroup } from '@lc/shared';

const MONEY = /^\d{1,12}$/;

export class CreateRoomTypeDto {
  @Matches(/^[A-Z0-9_]{2,12}$/, { message: 'Mã hạng phòng: 2-12 chữ in hoa, số hoặc _' }) code: string;
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(20) maxAdults: number;
  /** Trẻ em tối đa; bỏ trống = chưa khai báo */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(20) maxChildren?: number;
  @Matches(MONEY, { message: 'Giá phải là số nguyên VND' }) baseRate: string;
  @IsOptional() @Matches(MONEY) extraBedRate?: string;
  /** false = loại phòng Nội bộ: không mở bán, không tính công suất */
  @IsOptional() @IsBoolean() isSellable?: boolean;
}
export class UpdateRoomTypeDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) maxAdults?: number;
  /** Trẻ em tối đa; null = bỏ khai báo */
  @IsOptional() @IsInt() @Min(0) @Max(20) maxChildren?: number | null;
  @IsOptional() @Matches(MONEY, { message: 'Giá phải là số nguyên VND' }) baseRate?: string;
  @IsOptional() @Matches(MONEY) extraBedRate?: string;
  @IsOptional() @IsBoolean() isSellable?: boolean;
  /** Giá sàn (đã gồm phí, VAT); chuỗi rỗng = bỏ giá sàn */
  @IsOptional() @Matches(/^(\d{1,12})?$/, { message: 'Giá sàn phải là số nguyên VND' }) minRate?: string;
  /** false = lưu trữ hạng phòng (không xoá): chỉ khi không còn phòng đang dùng, đặt phòng chờ xếp, hợp đồng, khối sự kiện */
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateRoomDto {
  @Matches(/^[A-Za-z0-9-]{1,12}$/, { message: 'Số phòng: tối đa 12 ký tự chữ, số hoặc -' }) number: string;
  @IsUUID() roomTypeId: string;
}
export class UpdateRoomDto {
  @IsOptional() @IsUUID() roomTypeId?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class AuditQuery {
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
  @IsOptional() @IsString() @MaxLength(60) actor?: string;
  @IsOptional() @IsString() @MaxLength(60) entity?: string;
  @IsOptional() @IsString() @MaxLength(80) action?: string;
  @IsOptional() @IsString() @MaxLength(80) entityId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  /** Số dòng mỗi trang, mặc định 50 (rà giao diện 26/12: màn hình xem 25 dòng một trang). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(10) @Max(100) size?: number;
  @IsOptional() @IsIn(['1']) sensitiveOnly?: string;
}

/** Thông tin cơ sở: tên, địa chỉ, phí phục vụ, thuế GTGT mặc định (basis point: 500 = 5%) */
export class UpdatePropertyDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000) serviceChargeBp?: number;
  @IsOptional() @Type(() => Number) @IsIn([0, 500, 800, 1000], { message: 'Thuế GTGT: 0, 5, 8 hoặc 10%' }) defaultVatBp?: number;
}

/** Hạng phòng ban đầu khi thêm cơ sở; rooms = danh sách số phòng, có thể viết khoảng: "101-110, 201-205, V1" */
export class SetupRoomTypeDto {
  @Matches(/^[A-Z0-9_]{2,12}$/, { message: 'Mã hạng phòng: 2-12 chữ in hoa, số hoặc _' }) code: string;
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(20) maxAdults: number;
  @Matches(MONEY, { message: 'Giá phải là số nguyên VND' }) baseRate: string;
  @IsOptional() @IsString() @MaxLength(400) rooms?: string;
}

/** Thêm cơ sở mới vào chuỗi (cùng một pháp nhân). Cơ sở mới ở trạng thái Đang thiết lập cho tới khi kích hoạt. */
export class CreatePropertyDto {
  @Matches(/^[A-Z][A-Z0-9_]{2,29}$/, { message: 'Mã cơ sở: 3-30 chữ in hoa, số hoặc _, bắt đầu bằng chữ (vd LE_SUNRISE)' }) id: string;
  @IsString() @MinLength(3) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(30) shortName?: string;
  @IsIn(['HOTEL', 'RESORT', 'GLAMPING', 'VILLA', 'APARTMENT', 'RESTAURANT', 'SPA']) kind: string;
  @IsOptional() @IsString() @MaxLength(250) address?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000) serviceChargeBp?: number;
  @IsOptional() @Type(() => Number) @IsIn([0, 500, 800, 1000]) defaultVatBp?: number;
  /** Ngày kinh doanh đầu tiên; trống = ngày kinh doanh của cơ sở mẫu (hoặc hôm nay) */
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) businessDate?: string;
  /** Sao chép thiết lập từ cơ sở có sẵn */
  @IsOptional() @IsString() @MaxLength(30) copyFrom?: string;
  /** Nhóm thiết lập sao chép (Phase 177): SALES, FNB, SPA, HR, FINANCE (thuế, phí phục vụ, tích điểm, bút toán mẫu), QA (khai trương, tuần tra, trực an toàn), OPS (kho phụ, buồng phòng, tin nhắn, tự động, loa, chấm công) */
  @IsOptional() @IsIn([...BLUEPRINT_GROUPS], { each: true }) copy?: BlueprintGroup[];
  @IsOptional() @ValidateNested({ each: true }) @Type(() => SetupRoomTypeDto) roomTypes?: SetupRoomTypeDto[];
  /** 2 chữ cuối ký hiệu hoá đơn điện tử (vd SR -> 1C26MSR) */
  @IsOptional() @Matches(/^[A-Z]{2}$/, { message: 'Ký hiệu hoá đơn: 2 chữ in hoa' }) einvoiceSuffix?: string;
}

/** Phase 177: áp mẫu thiết lập cho cơ sở đang thiết lập, chưa có sổ sách */
export class ApplyBlueprintDto {
  @IsString() @MaxLength(30) copyFrom: string;
  @IsArray() @ArrayMinSize(1) @IsIn([...BLUEPRINT_GROUPS], { each: true }) copy: BlueprintGroup[];
}

export class PropertyStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED', 'CLOSED']) status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
}
