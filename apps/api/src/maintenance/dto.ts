import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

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
