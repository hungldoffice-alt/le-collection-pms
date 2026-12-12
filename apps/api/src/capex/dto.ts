import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateNested } from 'class-validator';

const MONEY = /^[1-9]\d{0,13}$/;

export class CapexProjectDto {
  @Matches(/^[A-Z0-9][A-Z0-9_-]{1,29}$/, { message: 'Mã dự án: chữ in hoa, số, gạch' }) code!: string;
  @IsString() @Length(3, 200) name!: string;
  @Matches(MONEY, { message: 'Ngân sách là số nguyên VND > 0' }) budget!: string;
  @IsOptional() @IsUUID() supplierId?: string;
  @IsDateString() startDate!: string;
  @IsDateString() endDate!: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class CapexProjectUpdateDto {
  @IsOptional() @IsString() @Length(3, 200) name?: string;
  @IsOptional() @Matches(MONEY) budget?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class CapexMilestoneDto {
  @IsString() @Length(2, 200) name!: string;
  @Matches(MONEY) amount!: string;
  @IsOptional() @IsDateString() dueDate?: string;
}

export class CapexInvoiceLinkDto {
  @IsUUID() purchaseInvoiceId!: string;
}

export class CapexCertifyDto {
  @IsString() @Length(2, 60) certificateNo!: string;
  @IsString() @Length(2, 120) contractorSignedBy!: string;
  @IsUUID() certificateAssetId!: string;
}

class RoomImpact {
  @IsUUID() roomId!: string;
  @IsIn(['WORK_ZONE', 'NOISE_BUFFER']) impact!: 'WORK_ZONE' | 'NOISE_BUFFER';
}
export class CapexRoomsDto {
  @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => RoomImpact) rooms!: RoomImpact[];
}

export class CapexStatusDto {
  @IsIn(['ACTIVE', 'COMPLETED', 'CANCELLED']) status!: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
