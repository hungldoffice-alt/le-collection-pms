import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { AgentKind, AllotmentKind, ContractRateType } from '@lc/db';
import { GuestInput } from '../reservations/dto';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^\d{1,12}$/;

export class CreateAgentDto {
  @Matches(/^[A-Z0-9-]{2,20}$/, { message: 'Mã đối tác: chữ in hoa, số, gạch ngang (2–20 ký tự)' }) code: string;
  @IsString() @MinLength(2) @MaxLength(150) name: string;
  @IsEnum(AgentKind) kind: AgentKind;
  @IsOptional() @Matches(/^\d{10}(-\d{3})?$/, { message: 'Mã số thuế 10 hoặc 13 số' }) taxCode?: string;
  @IsOptional() @IsString() @MaxLength(100) contactName?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(250) address?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
}

export class UpdateAgentDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150) name?: string;
  @IsOptional() @Matches(/^\d{10}(-\d{3})?$/) taxCode?: string;
  @IsOptional() @IsString() @MaxLength(100) contactName?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(250) address?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class RateInput {
  @IsUUID() roomTypeId: string;
  @Matches(VND, { message: 'rate là số nguyên VND' }) rate: string;
}

export class CreateContractDto {
  @IsUUID() agentId: string;
  @IsOptional() @Matches(/^[A-Z0-9-]{3,30}$/) code?: string;
  @IsEnum(ContractRateType) rateType: ContractRateType;
  @IsOptional() @IsEnum(AllotmentKind) allotmentKind?: AllotmentKind;
  @IsOptional() @Type(() => Number) @Min(0) @Max(50) commissionPct?: number;
  @Matches(DATE) validFrom: string;
  @Matches(DATE) validTo: string;
  @IsOptional() @IsInt() @Min(0) @Max(90) cutoffDays?: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => RateInput) rates: RateInput[];
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class UpdateContractDto {
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @Matches(DATE) validTo?: string;
  @IsOptional() @IsInt() @Min(0) @Max(90) cutoffDays?: number;
  @IsOptional() @Type(() => Number) @Min(0) @Max(50) commissionPct?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => RateInput) rates?: RateInput[];
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class SetAllotmentDto {
  @IsUUID() roomTypeId: string;
  /** đêm đầu và đêm cuối (gồm cả hai) */
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsInt() @Min(0) @Max(500) rooms: number;
  /** bắt buộc khi giảm allotment của hợp đồng mua đứt (chỉ quản lý) */
  @IsOptional() @IsString() @MinLength(5) @MaxLength(300) reason?: string;
}

export class RangeQuery {
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
}

export class AgentBookingDto {
  @Type(() => GuestInput) @ValidateNested() guest: GuestInput;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @IsUUID('all', { each: true }) roomIds: string[];
  @IsOptional() @IsInt() @Min(1) @Max(20) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsString() @MaxLength(50) agentRef?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class CommissionQuery {
  @IsOptional() @IsIn(['csv', 'xlsx']) format?: 'csv' | 'xlsx';
  @IsOptional() @IsIn(['ACCRUED', 'PAID', 'VOID']) status?: 'ACCRUED' | 'PAID' | 'VOID';
}

export class PayCommissionsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids: string[];
  @IsString() @MinLength(3) @MaxLength(80) paidRef: string;
}

export class VoidCommissionDto {
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
}

/** Phase 74: giá hợp đồng theo mùa */
export class ContractSeasonDto {
  @IsUUID() roomTypeId: string;
  @IsString() @MinLength(2) @MaxLength(60) name: string;
  @Matches(DATE) startDate: string;
  @Matches(DATE) endDate: string;
  @Matches(VND) rate: string;
}

export class SetContractSeasonsDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ContractSeasonDto) seasons: ContractSeasonDto[];
}
