import { IsOptional, IsString, Matches } from 'class-validator';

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
