import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

const MEALS = ['BREAKFAST', 'LUNCH', 'DINNER'] as const;
const STEPS = ['RECEIVING', 'PROCESSING', 'SERVING'] as const;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export class FoodCheckItemDto {
  @IsString() @Length(1, 200) item!: string;
  @IsBoolean() ok!: boolean;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class FoodSafetyLogDto {
  @IsOptional() @IsUUID() outletId?: string;
  /** mặc định hôm nay (giờ VN); được ghi bù tối đa 1 ngày trước */
  @IsOptional() @Matches(ISO) logDate?: string;
  @IsIn(MEALS) meal!: (typeof MEALS)[number];
  @IsIn(STEPS) step!: (typeof STEPS)[number];
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => FoodCheckItemDto) items!: FoodCheckItemDto[];
  @IsOptional() @IsNumber() @Min(-40) @Max(150) tempC?: number;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

export class FoodSampleDto {
  @IsOptional() @IsUUID() outletId?: string;
  @IsOptional() @Matches(ISO) logDate?: string;
  @IsIn(MEALS) meal!: (typeof MEALS)[number];
  @IsString() @Length(2, 200) dishName!: string;
  @IsOptional() @IsNumber() @Min(-40) @Max(20) storageTempC?: number;
}

export class FoodAlertAckDto {
  @IsString() @Length(5, 500) note!: string;
}
