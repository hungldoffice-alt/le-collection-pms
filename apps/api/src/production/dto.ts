import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const QTY = /^\d{1,11}(\.\d{1,3})?$/;
const MONEY = /^\d{1,12}$/;

class InputLine {
  /** Mặt hàng trong kho (để lập phiếu xuất nguyên liệu); bỏ trống nếu chỉ ghi nhận */
  @IsOptional() @IsUUID() itemId?: string;
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @Matches(QTY) qty!: string;
  @IsString() @MinLength(1) @MaxLength(20) unit!: string;
}

export class BatchDto {
  @IsIn(['LAUNDRY', 'WATER']) plant!: 'LAUNDRY' | 'WATER';
  @IsString() @MinLength(2) @MaxLength(120) product!: string;
  @IsString() @MinLength(1) @MaxLength(20) unit!: string;
  /** Mặc định = ngày kinh doanh */
  @IsOptional() @IsDateString() runDate?: string;
  @Matches(QTY) outputQty!: string;
  @IsOptional() @Matches(QTY) scrapQty?: string;
  @IsOptional() @IsInt() @Min(1) @Max(10000) targetYieldBp?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => InputLine) inputs?: InputLine[];
  /** Có kho thì lập phiếu xuất nguyên liệu (các dòng có itemId), ghi chi phí TK expenseAccount (mặc định 632) */
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @Matches(/^\d{3,10}$/) expenseAccount?: string;
  /** Phase 75: xưởng nước: số chai nhựa dùng một lần tránh được cho mỗi đơn vị thành phẩm */
  @IsOptional() @IsInt() @Min(0) @Max(1000) plasticAvoidedPerUnit?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ContainerAccountDto {
  @IsOptional() @IsString() @MaxLength(20) containerType?: string;
  /** Cơ sở trong chuỗi nhận bình, hoặc khách sỉ bên ngoài (customerName) */
  @IsOptional() @IsString() @MaxLength(40) counterpartyPropertyId?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) customerName?: string;
  @Matches(MONEY) depositPerUnit!: string;
}

export class ContainerAccountPatchDto {
  @IsOptional() @Matches(MONEY) depositPerUnit?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ContainerMoveDto {
  @IsIn(['DELIVER', 'RETURN', 'LOSS']) kind!: 'DELIVER' | 'RETURN' | 'LOSS';
  @IsInt() @Min(1) @Max(100000) qty!: number;
  @IsOptional() @IsDateString() moveDate?: string;
  @IsOptional() @IsString() @MaxLength(60) ref?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
