import { TransferDirection } from '@lc/db';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const ODO = 9_999_999;

export class VehicleDto {
  @Matches(/^[A-Z0-9-]{2,20}$/, { message: 'Mã xe 2-20 ký tự in hoa, số, gạch ngang' }) code: string;
  @IsString() @MinLength(2) @MaxLength(100) name: string;
  @IsOptional() @IsString() @MaxLength(20) plate?: string;
  @IsInt() @Min(1) @Max(60) seats: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) luggage?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Phase 114: ghi công tơ mét mỗi chuyến (xe thuê ngoài có thể tắt), định mức lít / 100 km */
  @IsOptional() @IsBoolean() trackOdometer?: boolean;
  @IsOptional() @Matches(/^\d{1,2}(\.\d{1,2})?$/, { message: 'Định mức lít / 100 km dạng 8.5' }) fuelBaselineL100?: string | null;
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
  /** Phase 114: công tơ mét đầu / cuối chuyến, bắt buộc khi hoàn tất với xe có ghi công tơ */
  @IsOptional() @IsInt() @Min(0) @Max(ODO) odometerStart?: number;
  @IsOptional() @IsInt() @Min(1) @Max(ODO) odometerEnd?: number;
  @IsOptional() @IsUUID() routeId?: string;
}

export class FleetRouteDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã tuyến 2-20 ký tự in hoa, số, gạch' }) code: string;
  @IsString() @MinLength(2) @MaxLength(100) name: string;
  @Matches(/^\d{1,4}(\.\d)?$/, { message: 'Số km dạng 42 hoặc 42.5' }) expectedKm: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class TripDto {
  @IsUUID() vehicleId: string;
  @IsIn(['LOGISTICS', 'OTHER', 'TRANSFER']) purpose: 'LOGISTICS' | 'OTHER' | 'TRANSFER';
  @IsOptional() @IsUUID() routeId?: string;
  @IsOptional() @IsString() @MaxLength(300) stops?: string;
  @IsOptional() @IsString() @MaxLength(100) driverName?: string;
  @IsOptional() @IsISO8601() startedAt?: string;
  @IsInt() @Min(0) @Max(ODO) odometerStart: number;
  @IsInt() @Min(1) @Max(ODO) odometerEnd: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class FuelLogDto {
  @IsUUID() vehicleId: string;
  @IsOptional() @IsISO8601() filledAt?: string;
  @IsInt() @Min(0) @Max(ODO) odometer: number;
  @Matches(/^\d{1,4}(\.\d{1,2})?$/, { message: 'Số lít dạng 35.5' }) liters: string;
  @Matches(/^\d{1,12}$/) amount: string;
  @IsOptional() @IsBoolean() fullTank?: boolean;
  @IsOptional() @IsString() @MaxLength(100) station?: string;
  @IsOptional() @IsString() @MaxLength(40) receiptNo?: string;
}

export class VoidDto {
  @IsString() @MinLength(10) @MaxLength(300) reason: string;
}

export class FleetQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to: string;
  @IsOptional() @IsUUID() vehicleId?: string;
}

export class TransferListQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to: string;
}
