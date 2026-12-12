import { SpaAppointmentStatus, SpaSettlement } from '@lc/db';
import { IsBoolean, IsEnum, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

const MONEY = /^\d{1,12}$/;

export class CreateSpaServiceDto {
  @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'code chỉ gồm chữ in hoa, số, gạch dưới' }) code: string;
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(30) category?: string;
  @IsOptional() @Matches(/^[A-Z_]{2,20}$/, { message: 'loại phòng chỉ gồm chữ in hoa' }) resourceKind?: string;
  @IsInt() @Min(10) @Max(480) durationMin: number;
  @IsOptional() @IsInt() @Min(0) @Max(120) bufferMin?: number;
  @Matches(MONEY, { message: 'price là số nguyên VND' }) price: string;
}

export class UpdateSpaServiceDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsInt() @Min(10) @Max(480) durationMin?: number;
  @IsOptional() @IsInt() @Min(0) @Max(120) bufferMin?: number;
  @IsOptional() @Matches(MONEY, { message: 'price là số nguyên VND' }) price?: string;
  @IsOptional() @Matches(/^[A-Z_]{2,20}$/, { message: 'loại phòng chỉ gồm chữ in hoa' }) resourceKind?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateTherapistDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @IsIn(['F', 'M']) gender?: 'F' | 'M';
  @IsOptional() @IsUUID() userId?: string;
  /** Phase 46: hoa hồng, phần vạn giá khách trả (1000 = 10%) */
  @IsOptional() @IsInt() @Min(0) @Max(10000) commissionBp?: number;
}

export class UpdateTherapistDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsIn(['F', 'M']) gender?: 'F' | 'M';
  @IsOptional() @IsInt() @Min(0) @Max(10000) commissionBp?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateResourceDto {
  @IsString() @MinLength(1) @MaxLength(60) name: string;
  @IsOptional() @Matches(/^[A-Z_]{2,20}$/, { message: 'loại phòng chỉ gồm chữ in hoa' }) kind?: string;
}

export class BookSpaDto {
  @IsUUID() serviceId: string;
  /** Thời điểm bắt đầu, ISO có múi giờ, vd 2026-12-10T14:00:00+07:00 */
  @IsISO8601({ strict: true }) startsAt: string;
  @IsOptional() @IsUUID() therapistId?: string;
  @IsOptional() @IsIn(['F', 'M']) therapistGender?: 'F' | 'M';
  @IsOptional() @IsUUID() resourceId?: string;
  /** Khách đang lưu trú: lấy tên khách từ đặt phòng */
  @IsOptional() @IsUUID() reservationId?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) guestName?: string;
  @IsOptional() @Matches(/^[0-9+ ]{8,15}$/, { message: 'Số điện thoại không hợp lệ' }) guestPhone?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Giảm giá phần trăm (khuyến mãi). Trên 20% chỉ quản lý được duyệt. */
  @IsOptional() @IsInt() @Min(0) @Max(50) discountPct?: number;
  @ValidateIf((o) => (o.discountPct ?? 0) > 0) @IsString() @MinLength(3) @MaxLength(120) discountNote?: string;
}

export class SpaStatusDto {
  @IsIn([SpaAppointmentStatus.CHECKED_IN, SpaAppointmentStatus.IN_PROGRESS, SpaAppointmentStatus.CANCELLED, SpaAppointmentStatus.NO_SHOW])
  status: SpaAppointmentStatus;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class CompleteSpaDto {
  @IsEnum(SpaSettlement) settlement: SpaSettlement;
  /** Ghi vào phòng: đặt phòng của khách (bỏ trống thì dùng đặt phòng gắn với lịch hẹn) */
  @IsOptional() @IsUUID() reservationId?: string;
}
