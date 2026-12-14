import { HousekeepingStatus } from '@lc/db';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SetHkStatusDto {
  @IsEnum(HousekeepingStatus) status: HousekeepingStatus;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Hoàn tác lần đổi trạng thái vừa rồi của chính mình (trong 10 phút): được về trạng thái cũ kể cả khi quy trình thường không cho */
  @IsOptional() @IsBoolean() revert?: boolean;
  /** Tạm ngừng (OUT_OF_SERVICE): dự kiến xong, bắt buộc cùng lý do (note) */
  @IsOptional() @Matches(DATE) until?: string;
}

export class AssignDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID('all', { each: true }) roomIds: string[];
  /** null = bỏ phân công */
  @ValidateIf((o) => o.userId !== null) @IsUUID() userId: string | null;
}

export class OutOfOrderDto {
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsString() @MinLength(3) @MaxLength(500) reason: string;
  /** Số phiếu sửa chữa / yêu cầu kỹ thuật */
  @IsOptional() @IsString() @MaxLength(60) ticketRef?: string;
}

export class MinibarItemDto {
  @IsString() @MaxLength(120) description: string;
  @Matches(/^\d{1,12}$/) gross: string;
  @IsOptional() @IsInt() @Min(1) @Max(99) quantity?: number;
}
export class DamageItemDto {
  @IsString() @MinLength(3) @MaxLength(160) description: string;
  @Matches(/^\d{1,12}$/) gross: string;
}
export class DepartureCheckDto {
  @IsUUID() roomId: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Phase 90: một chạm "Không dùng gì" */
  @IsOptional() @IsBoolean() noConsumption?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => DamageItemDto) damages?: DamageItemDto[];
  @IsOptional() @IsUUID() photoId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => MinibarItemDto) minibar?: MinibarItemDto[];
}

/** Ghi minibar khi khách đang ở: đơn giá x số lượng từng món */
export class MinibarPostItemDto {
  @IsString() @MinLength(2) @MaxLength(120) description: string;
  @Matches(/^\d{1,10}$/) unitPrice: string;
  @IsInt() @Min(1) @Max(99) quantity: number;
}
export class MinibarPostDto {
  @IsUUID() roomId: string;
  /** Mã lần gửi do máy tạo: gửi lại cùng mã thì không ghi trùng */
  @IsUUID() requestId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => MinibarPostItemDto) items: MinibarPostItemDto[];
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
