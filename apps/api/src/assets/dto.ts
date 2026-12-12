import { Type } from 'class-transformer';
import { EQUIPMENT_TYPES } from '@lc/shared';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { AllocationBasis, AssetKind } from '@lc/db';

const MONEY = /^\d{1,15}$/;
const ACCOUNT = /^\d{3,6}$/;
export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
export const ASSET_SOURCES = ['OPENING', 'CASH', 'BANK', 'PAYABLE', 'STOCK'] as const;
export type AssetSource = (typeof ASSET_SOURCES)[number];
/** TK chi phí nhận khấu hao / phân bổ: chi phí SXKD dở dang, chung, giá vốn, bán hàng, quản lý, chi phí khác */
export const EXPENSE_PREFIXES = ['154', '627', '632', '641', '642', '811'];
/** TK mặc định theo loại tài sản (TT99) */
export const KIND_ACCOUNTS: Record<AssetKind, { asset: string; accum: string | null }> = {
  FIXED_TANGIBLE: { asset: '211', accum: '2141' },
  FIXED_INTANGIBLE: { asset: '213', accum: '2143' },
  TOOL: { asset: '242', accum: null },
  PREPAID: { asset: '242', accum: null },
};

export const ASSET_CATEGORIES = ['FFE', 'OSE', 'IT', 'VEHICLE', 'BUILDING', 'OTHER'];

export class AssetDto {
  @IsString() @Matches(/^[A-Z0-9_.-]{2,30}$/, { message: 'Mã tài sản: chữ in hoa, số, dấu - _ . (2–30 ký tự)' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(200) name!: string;
  @IsIn(Object.values(AssetKind)) kind!: AssetKind;
  @IsString() propertyId!: string;
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
  @IsOptional() @IsString() @MaxLength(100) location?: string;
  @IsOptional() @Matches(ACCOUNT) assetAccount?: string;
  @IsOptional() @Matches(ACCOUNT) accumAccount?: string;
  @Matches(ACCOUNT) expenseAccount!: string;
  @Matches(MONEY) cost!: string;
  /** Thuế GTGT đầu vào (khi mua mới trả tiền / ghi nợ): Nợ 1331 */
  @IsOptional() @Matches(MONEY) vat?: string;
  /** Hao mòn / đã phân bổ luỹ kế khi đưa tài sản cũ vào sổ */
  @IsOptional() @Matches(MONEY) openingAccum?: string;
  /** Số tháng khấu hao / phân bổ còn lại kể từ tháng bắt đầu */
  @IsInt() @Min(1) @Max(600) months!: number;
  @IsOptional() @Matches(PERIOD) startMonth?: string;
  @IsDateString() acquiredOn!: string;
  @IsIn(ASSET_SOURCES) source!: AssetSource;
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Phase 53: nhóm FF&E / OS&E, phòng đang đặt, số sê-ri, hạn bảo hành */
  @IsOptional() @IsIn(ASSET_CATEGORIES) category?: string;
  @IsOptional() @IsUUID() roomId?: string | null;
  @IsOptional() @IsString() @MaxLength(60) serialNo?: string;
  @IsOptional() @IsDateString() warrantyExpiresAt?: string | null;
  /** Phase 98: thiết bị trọng yếu tính điểm sức khoẻ */
  @IsOptional() @IsBoolean() isCritical?: boolean;
  @IsOptional() @IsIn([...EQUIPMENT_TYPES]) equipmentType?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(3650) serviceIntervalDays?: number;
  @IsOptional() @IsDateString() lastServicedAt?: string | null;
}

export class UpdateAssetDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
  @IsOptional() @IsString() @MaxLength(100) location?: string;
  @IsOptional() @Matches(ACCOUNT) expenseAccount?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Phase 53: nhóm FF&E / OS&E, phòng đang đặt, số sê-ri, hạn bảo hành */
  @IsOptional() @IsIn(ASSET_CATEGORIES) category?: string;
  @IsOptional() @IsUUID() roomId?: string | null;
  @IsOptional() @IsString() @MaxLength(60) serialNo?: string;
  @IsOptional() @IsDateString() warrantyExpiresAt?: string | null;
  /** Phase 98: thiết bị trọng yếu tính điểm sức khoẻ */
  @IsOptional() @IsBoolean() isCritical?: boolean;
  @IsOptional() @IsIn([...EQUIPMENT_TYPES]) equipmentType?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(3650) serviceIntervalDays?: number;
  @IsOptional() @IsDateString() lastServicedAt?: string | null;
}

export class TransferAssetDto {
  @IsString() toPropertyId!: string;
  @IsDateString() date!: string;
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
  @IsOptional() @IsUUID() roomId?: string;
}

export class DisposeDto {
  @IsDateString() date!: string;
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
  @IsOptional() @Matches(MONEY) proceeds?: string;
  @IsOptional() @IsIn(['CASH', 'BANK']) proceedsMethod?: 'CASH' | 'BANK';
}

export class DepreciationRunDto {
  @Matches(PERIOD) period!: string;
  @IsOptional() @IsString() propertyId?: string;
}

export class ReverseRunDto {
  @IsDateString() date!: string;
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

export class TemplateLineDto {
  @Matches(ACCOUNT) account!: string;
  @IsIn(['D', 'C']) side!: 'D' | 'C';
  /** 0 = nhập số tiền khi ghi */
  @Matches(MONEY) amount!: string;
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
}

export class JournalTemplateDto {
  @IsString() @Matches(/^[A-Z0-9_.-]{2,30}$/) code!: string;
  @IsString() @MinLength(2) @MaxLength(200) name!: string;
  @IsOptional() @IsIn(['TH', 'PC', 'PT', 'BC', 'BN']) voucherType?: 'TH' | 'PC' | 'PT' | 'BC' | 'BN';
  @IsOptional() @IsString() propertyId?: string;
  @IsString() @MinLength(2) @MaxLength(300) description!: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => TemplateLineDto) lines!: TemplateLineDto[];
}

export class UpdateJournalTemplateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(300) description?: string;
  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => TemplateLineDto) lines?: TemplateLineDto[];
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class PostTemplateDto {
  @IsDateString() date!: string;
  /** Số tiền từng dòng theo thứ tự (ghi đè số tiền mẫu) */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @Matches(MONEY, { each: true }) amounts?: string[];
  @IsOptional() @IsString() @MaxLength(300) description?: string;
}

export class ShareDto {
  @IsString() propertyId!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) percent!: number;
}

export class AllocationRuleDto {
  @IsString() @Matches(/^[A-Z0-9_.-]{2,30}$/) code!: string;
  @IsString() @MinLength(2) @MaxLength(200) name!: string;
  @Matches(ACCOUNT) account!: string;
  @IsIn(Object.values(AllocationBasis)) basis!: AllocationBasis;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsString({ each: true }) targets!: string[];
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ShareDto) shares?: ShareDto[];
}

export class UpdateAllocationRuleDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) name?: string;
  @IsOptional() @IsIn(Object.values(AllocationBasis)) basis?: AllocationBasis;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsString({ each: true }) targets?: string[];
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ShareDto) shares?: ShareDto[] | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class PeriodDto {
  @Matches(PERIOD) period!: string;
}
