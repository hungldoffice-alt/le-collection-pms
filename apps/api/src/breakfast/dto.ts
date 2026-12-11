import { IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class BreakfastQuery {
  @IsOptional() @Matches(DATE) date?: string;
}

export class BreakfastCheckDto {
  @IsUUID() reservationId: string;
  @Matches(DATE) date: string;
  @IsInt() @Min(0) @Max(40) adults: number;
  @IsOptional() @IsInt() @Min(0) @Max(40) children?: number;
  /** Giá một suất ăn sáng thêm (người lớn) nếu mã giá không có gói ăn sáng; trẻ em tính nửa giá */
  @IsOptional() @Matches(/^\d{1,9}$/, { message: 'Giá phải là số nguyên VND' }) extraPrice?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
