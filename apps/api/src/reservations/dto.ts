import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^-?\d{1,15}$/;

export class GuestInput {
  @IsString() @MinLength(2) fullName: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() nationality?: string;
}

export class RoomLineInput {
  @IsUUID() roomId: string;
  /** Giá mỗi đêm (VND, đã gồm phí và VAT), dạng chuỗi số nguyên. Bỏ trống = giá gốc hạng phòng. */
  @IsOptional() @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight?: string;
}

export class CreateReservationDto {
  @IsString() propertyId: string;
  @ValidateNested() @Type(() => GuestInput) guest: GuestInput;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => RoomLineInput) rooms: RoomLineInput[];
  @IsOptional() @IsString() channel?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() @MaxLength(80) segment?: string;
  @IsOptional() @IsString() @MaxLength(500) specialRequest?: string;
  /** Khách vãng lai: tạo và nhận phòng ngay; ngày đến phải là ngày kinh doanh */
  @IsOptional() @IsBoolean() walkIn?: boolean;
}

export class CancelReservationDto {
  @IsString() @MinLength(3) reason: string;
}

export class GuestPatch {
  @IsOptional() @IsString() @MinLength(2) fullName?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() nationality?: string;
}

/** Sửa thông tin đặt phòng (không đổi ngày, không đổi phòng: dùng move-room, change-dates) */
export class UpdateReservationDto {
  @IsOptional() @ValidateNested() @Type(() => GuestPatch) guest?: GuestPatch;
  @IsOptional() @IsInt() @Min(1) @Max(20) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsOptional() @IsString() @MaxLength(500) specialRequest?: string;
  @IsOptional() @IsString() @MaxLength(80) channel?: string;
  @IsOptional() @IsString() @MaxLength(80) segment?: string;
  @IsOptional() @IsString() @MaxLength(80) agentRef?: string;
}

export class MoveRoomDto {
  @IsUUID() reservationRoomId: string;
  @IsUUID() roomId: string;
  /** Giá mới mỗi đêm cho các đêm còn lại; bỏ trống = giữ giá cũ */
  @IsOptional() @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight?: string;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class ChangeDatesDto {
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
}

export class SetRateDto {
  @IsUUID() reservationRoomId: string;
  @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight: string;
}

export const RES_STATUSES = ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW'] as const;

export class ListReservationsQuery {
  @IsOptional() @IsString() q?: string;
  /** Nhiều trạng thái ngăn bởi dấu phẩy */
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsIn(['arrival', 'departure', 'stay', 'created']) dateField?: 'arrival' | 'departure' | 'stay' | 'created';
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
  @IsOptional() @IsString() channel?: string;
  @IsOptional() @IsString() segment?: string;
  @IsOptional() @IsUUID() agentId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) size?: number;
}

export class NoShowDto {
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}
