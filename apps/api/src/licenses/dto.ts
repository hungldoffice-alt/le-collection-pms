import { ComplianceKind, Role } from '@lc/db';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ComplianceDocDto {
  @IsIn(Object.values(ComplianceKind)) kind: ComplianceKind;
  @IsString() @MinLength(2) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(80) docNumber?: string;
  @IsOptional() @IsString() @MaxLength(200) issuer?: string;
  @IsOptional() @Matches(DATE) issueDate?: string;
  @Matches(DATE) expiryDate: string;
  @IsOptional() @IsInt() @Min(1) @Max(365) renewalLeadDays?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Phase 95: chi phí gia hạn dự kiến (VND), vai trò phụ trách gia hạn, nhà cung cấp tự gia hạn */
  @IsOptional() @Matches(/^\d{0,13}$/, { message: 'Chi phí gia hạn là số nguyên VND' }) renewalCost?: string;
  @IsOptional() @IsIn(Object.values(Role)) ownerRole?: Role;
  @IsOptional() @IsBoolean() autoRenew?: boolean;
}

/** Gia hạn: lập bản mới, bản cũ ngừng theo dõi */
export class RenewDocDto {
  @IsOptional() @IsString() @MaxLength(80) docNumber?: string;
  @IsOptional() @Matches(DATE) issueDate?: string;
  @Matches(DATE) expiryDate: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @Matches(/^\d{0,13}$/, { message: 'Chi phí gia hạn là số nguyên VND' }) renewalCost?: string;
}
