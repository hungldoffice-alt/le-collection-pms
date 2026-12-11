import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^[1-9]\d{0,14}$/;

export class CompanyDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã: chữ in hoa, số, - _ (2–20 ký tự)' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(200) name!: string;
  @IsOptional() @Matches(/^\d{10}(-\d{3})?$/, { message: 'Mã số thuế 10 số hoặc 10 số-3 số' }) taxCode?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsEmail() billingEmail?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(100) contactName?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @Matches(VND) creditLimit?: string;
}
export class AccountUpdateDto {
  @IsOptional() @ValidateIf((_, v) => v !== null && v !== '') @Matches(/^\d{1,15}$/) creditLimit?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @IsEmail() billingEmail?: string;
}
export class InvoiceQuery {
  @IsOptional() @IsUUID() agentId?: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsIn(['OPEN', 'PAID', 'VOID']) status?: string;
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
}
export class AllocationLine {
  @IsUUID() invoiceId!: string;
  @Matches(VND) amount!: string;
}
export class ReceiptDto {
  @IsUUID() agentId!: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsIn(['CASH', 'BANK']) method!: 'CASH' | 'BANK';
  @Matches(VND, { message: 'Số tiền là số nguyên VND dương' }) amount!: string;
  @Matches(DATE) date!: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsBoolean() autoApply?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationLine) allocations?: AllocationLine[];
}
export class ApplyDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationLine) allocations!: AllocationLine[];
}
export class TransferItem {
  @IsUUID() folioId!: string;
  @IsOptional() @IsUUID() agentId?: string;
}
export class TransferDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => TransferItem) items!: TransferItem[];
}
