import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsEnum, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { BeoCategory, BillingRoute, EventStatus, FunctionSetup } from '@lc/db';
import { GuestInput } from '../reservations/dto';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const VND = /^\d{1,12}$/;
export const EVENT_KINDS = ['MEETING', 'CONFERENCE', 'WEDDING', 'GALA', 'INCENTIVE', 'TEAM_BUILDING', 'OTHER'] as const;

export class CreateSpaceDto {
  @Matches(/^[A-Z0-9-]{2,20}$/, { message: 'Mã không gian: chữ in hoa, số, gạch ngang' }) code: string;
  @IsString() @MinLength(2) @MaxLength(100) name: string;
  @IsOptional() @IsInt() @Min(1) areaM2?: number;
  @IsObject() capacity: Partial<Record<FunctionSetup, number>>;
  @IsOptional() @Matches(VND) halfDayRate?: string;
  @IsOptional() @Matches(VND) fullDayRate?: string;
  @IsOptional() @IsBoolean() outdoor?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(720) setupMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(720) teardownMinutes?: number;
}

export class UpdateSpaceDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsInt() @Min(1) areaM2?: number;
  @IsOptional() @IsObject() capacity?: Partial<Record<FunctionSetup, number>>;
  @IsOptional() @Matches(VND) halfDayRate?: string;
  @IsOptional() @Matches(VND) fullDayRate?: string;
  @IsOptional() @IsBoolean() outdoor?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(720) setupMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(720) teardownMinutes?: number;
}

export class CreateEventDto {
  @IsString() @MinLength(2) @MaxLength(150) name: string;
  @IsOptional() @IsIn(EVENT_KINDS) kind?: string;
  @IsOptional() @IsUUID() agentId?: string;
  @IsString() @MinLength(2) @MaxLength(100) contactName: string;
  @IsOptional() @IsString() @MaxLength(30) contactPhone?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsInt() @Min(1) @Max(5000) pax: number;
  @Matches(DATE) startDate: string;
  @Matches(DATE) endDate: string;
  @IsOptional() @Matches(DATE) optionDate?: string;
  @IsOptional() @Matches(DATE) blockCutoff?: string;
  @IsOptional() @Matches(VND) depositRequired?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class UpdateEventDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150) name?: string;
  @IsOptional() @IsIn(EVENT_KINDS) kind?: string;
  @IsOptional() @IsUUID() agentId?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) contactName?: string;
  @IsOptional() @IsString() @MaxLength(30) contactPhone?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5000) pax?: number;
  @IsOptional() @Matches(DATE) startDate?: string;
  @IsOptional() @Matches(DATE) endDate?: string;
  @IsOptional() @Matches(DATE) optionDate?: string;
  @IsOptional() @Matches(DATE) blockCutoff?: string;
  @IsOptional() @Matches(VND) depositRequired?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class EventStatusDto {
  @IsEnum(EventStatus) status: EventStatus;
  @IsOptional() @IsString() @MinLength(5) @MaxLength(500) reason?: string;
}

export class SessionDto {
  @IsUUID() spaceId: string;
  @IsString() @MinLength(2) @MaxLength(120) title: string;
  @Matches(DATE) date: string;
  @Matches(TIME, { message: 'Giờ dạng HH:MM' }) start: string;
  @Matches(TIME, { message: 'Giờ dạng HH:MM' }) end: string; // nhỏ hơn giờ bắt đầu = kết thúc sau nửa đêm
  @IsEnum(FunctionSetup) setup: FunctionSetup;
  @IsInt() @Min(1) @Max(5000) pax: number;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  /** Phase 50: phút dựng trước giờ bắt đầu / dọn sau giờ kết thúc; bỏ trống = mặc định của không gian */
  @IsOptional() @IsInt() @Min(0) @Max(720) setupMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(720) teardownMinutes?: number;
}

export class MilestoneDto {
  @IsString() @MinLength(2) @MaxLength(80) label: string;
  @Matches(DATE) dueDate: string;
  @Matches(VND, { message: 'Số tiền là số nguyên VND' }) amount: string;
}

export class MilestonesDto {
  @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => MilestoneDto) milestones: MilestoneDto[];
}

export class TaskQuery {
  @IsOptional() @IsIn(['FNB', 'AV_ENGINEERING', 'SETUP', 'OTHER']) department?: string;
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsOptional() @IsIn(['OPEN', 'DONE', 'ALL']) status?: string;
}

export class ItemDto {
  @IsEnum(BeoCategory) category: BeoCategory;
  @IsString() @MinLength(2) @MaxLength(200) description: string;
  @IsInt() @Min(1) @Max(100000) quantity: number;
  @Matches(VND, { message: 'Đơn giá là số nguyên VND' }) unitPrice: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class BlockDto {
  @IsUUID() roomTypeId: string;
  @Matches(DATE) from: string; // đêm đầu
  @Matches(DATE) to: string; // đêm cuối (gồm)
  @IsInt() @Min(0) @Max(500) rooms: number; // 0 = bỏ khối các đêm này
  @Matches(VND) rate: string;
}

export class EventBookingDto {
  @ValidateNested() @Type(() => GuestInput) guest: GuestInput;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsUUID('4', { each: true }) roomIds: string[];
  @IsOptional() @IsInt() @Min(1) @Max(10) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10) children?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class EventListQuery {
  @IsOptional() @IsEnum(EventStatus) status?: EventStatus;
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
}

export class DiaryQuery {
  @Matches(DATE) from: string;
  @Matches(DATE) to: string; // gồm
}

export class EventBillingDto {
  @IsIn(Object.values(BillingRoute)) roomBilling: BillingRoute;
  /** Áp dụng cho các phòng của đoàn đã đặt (chưa trả phòng) */
  @IsOptional() @IsBoolean() applyToExisting?: boolean;
}

export class ReservationBillingDto {
  @IsIn(Object.values(BillingRoute)) billingRoute: BillingRoute;
}

/** Một dòng rooming list: một khách, một phòng. Hạng phòng ghi mã hoặc tên; số phòng bỏ trống thì hệ thống tự xếp. */
export class RoomingRow {
  @IsString() @MinLength(2) @MaxLength(120) fullName: string;
  @IsString() @MinLength(1) @MaxLength(60) roomType: string;
  @IsOptional() @IsString() @MaxLength(20) roomNumber?: string;
  @IsOptional() @IsInt() @Min(1) @Max(10) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10) children?: number;
  @IsOptional() @IsString() @MaxLength(3) nationality?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @Matches(DATE) checkIn?: string;
  @IsOptional() @Matches(DATE) checkOut?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RoomingListDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => RoomingRow) rows: RoomingRow[];
  /** true: chỉ kiểm tra và xếp phòng thử, không tạo đặt phòng */
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class GroupActionDto {
  /** Bỏ trống = mọi đặt phòng của đoàn đủ điều kiện */
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('4', { each: true }) reservationIds?: string[];
}
