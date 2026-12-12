import { HousekeepingStatus } from '@lc/db';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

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
