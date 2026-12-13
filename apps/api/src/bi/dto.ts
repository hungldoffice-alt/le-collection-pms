import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class BriefingQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
}

export class RevenueTargetDto {
  @IsString() propertyId!: string;
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Tháng dạng YYYY-MM' }) month!: string;
  @Matches(/^\d{1,15}$/, { message: 'Chỉ tiêu là số tiền (đồng)' }) amount!: string;
}

export class TargetQuery {
  @Matches(/^\d{4}$/) year!: string;
}

/** Phase 128: bảng điều hành nhiều chiều */
export class ExplorerQueryDto {
  @IsIn(['chain', 'entity', 'property', 'center', 'channel']) level!: 'chain' | 'entity' | 'property' | 'center' | 'channel';
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to!: string;
  @IsOptional() @IsString() @MaxLength(60) entityId?: string;
  @IsOptional() @IsString() @MaxLength(60) propertyId?: string;
  @IsOptional() @IsIn(['ROOMS', 'FB', 'SPA', 'LAUNDRY', 'WATER', 'OTHER']) center?: string;
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: string;
}
