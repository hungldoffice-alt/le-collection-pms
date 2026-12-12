import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ForecastQuery {
  @IsOptional() @Matches(DATE) date?: string;
}

export class ForecastRunDto {
  /** Ngày phục vụ ăn sáng; bỏ trống = ngày mai theo ngày kinh doanh của cơ sở */
  @IsOptional() @Matches(DATE) date?: string;
}

export class ForecastHistoryQuery {
  @Matches(DATE) from!: string;
  @Matches(DATE) to!: string;
}

export class FoodCostRunDto {
  /** Thứ Hai đầu tuần cần rà */
  @Matches(DATE) weekFrom!: string;
}

export class FoodCostListQuery {
  @IsOptional() @IsString() propertyId?: string;
}

export class FoodCostExplainDto {
  @IsString() @MinLength(10, { message: 'Giải trình tối thiểu 10 ký tự' }) @MaxLength(1000) explanation!: string;
}
