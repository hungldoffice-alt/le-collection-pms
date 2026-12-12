import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SeasonBufferDto {
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @Matches(DATE) startDate!: string;
  @Matches(DATE) endDate!: string;
  /** phần vạn: 12000 = cộng thêm 20% */
  @IsInt() @Min(5000) @Max(30000) multiplierBp!: number;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class ReorderQuery {
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsIn(['1', 'true']) onlyBelow?: string;
}

export class EsgQuery {
  @Matches(DATE) from!: string;
  @Matches(DATE) to!: string;
}

export class EcoOptInDto {
  @IsUUID() reservationId!: string;
  @IsIn(['LINEN_REUSE', 'SKIP_SERVICE']) kind!: 'LINEN_REUSE' | 'SKIP_SERVICE';
  /** Mặc định = ngày kinh doanh */
  @IsOptional() @Matches(DATE) night?: string;
}
