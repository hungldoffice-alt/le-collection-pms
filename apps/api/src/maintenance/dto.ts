import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class WorkOrderDto {
  @IsOptional() @IsUUID() assetId?: string;
  @IsIn(['CORRECTIVE', 'SCHEDULED_SERVICE']) kind!: 'CORRECTIVE' | 'SCHEDULED_SERVICE';
  @IsString() @MinLength(3) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}

export class WorkOrderQuery {
  @IsOptional() @IsIn(['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED', 'ACTIVE']) status?: string;
}

export class WorkOrderDoneDto {
  @IsString() @MinLength(5) @MaxLength(1000) resultNote!: string;
  /** đã bảo dưỡng thiết bị: cập nhật ngày bảo dưỡng gần nhất (mặc định có cho phiếu kiểm tra phòng ngừa và bảo dưỡng định kỳ) */
  @IsOptional() @IsBoolean() serviced?: boolean;
}

export class WorkOrderCancelDto {
  @IsString() @MinLength(5) @MaxLength(500) resultNote!: string;
}

// ---------------------------------------------------------------- Phase 107: phụ tùng, bảo hành

export class SpareItemDto {
  @IsUUID() itemId!: string;
  @IsInt() @Min(1) @Max(1000) minSpareQty!: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class AssetSparesDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => SpareItemDto) items!: SpareItemDto[];
}

export class AssetWarrantyDto {
  @IsOptional() @IsUUID() warrantySupplierId?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(720) warrantySlaHours?: number | null;
  @IsOptional() @IsString() @MaxLength(200) warrantyContact?: string | null;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) warrantyExpiresAt?: string | null;
}
