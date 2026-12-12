import { TransferDirection } from '@lc/db';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class VehicleDto {
  @Matches(/^[A-Z0-9-]{2,20}$/, { message: 'Mã xe 2-20 ký tự in hoa, số, gạch ngang' }) code: string;
  @IsString() @MinLength(2) @MaxLength(100) name: string;
  @IsOptional() @IsString() @MaxLength(20) plate?: string;
  @IsInt() @Min(1) @Max(60) seats: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) luggage?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateTransferDto {
  @IsOptional() @IsUUID() reservationId?: string;
  /** Hoặc mã đặt phòng (lễ tân gõ tay) */
  @IsOptional() @IsString() @MaxLength(30) reservationCode?: string;
  @IsIn(Object.values(TransferDirection)) direction: TransferDirection;
  @IsOptional() @IsIn(['AIRPORT', 'PIER', 'OTHER']) location?: string;
  @IsOptional() @IsString() @MaxLength(120) place?: string;
  @IsOptional() @Matches(/^[A-Z0-9]{2,3}\s?\d{1,5}[A-Z]?$/i, { message: 'Số hiệu chuyến bay / tàu không hợp lệ (vd VN1825)' }) flightNumber?: string;
  @IsISO8601() scheduledAt: string;
  /** Thời gian xe bận cả đi lẫn về, phút (mặc định 90) */
  @IsOptional() @IsInt() @Min(15) @Max(720) durationMin?: number;
  @IsInt() @Min(1) @Max(60) passengerCount: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) luggageCount?: number;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) guestName?: string;
  @IsOptional() @Matches(/^\d{1,12}$/) price?: string;
  @IsOptional() @IsBoolean() complimentary?: boolean;
  @IsOptional() @IsString() @MinLength(5) @MaxLength(300) compReason?: string;
  @IsOptional() @IsUUID() vehicleId?: string;
  @IsOptional() @IsUUID() driverId?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class AssignTransferDto {
  @IsUUID() vehicleId: string;
  @IsOptional() @IsUUID() driverId?: string;
}

export class TransferStatusDto {
  @IsIn(['DONE', 'CANCELLED', 'NO_SHOW']) status: 'DONE' | 'CANCELLED' | 'NO_SHOW';
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class TransferListQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to: string;
}
