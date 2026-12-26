import { Type } from 'class-transformer';
import { AR_FX_CURRENCIES } from '@lc/shared';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^[1-9]\d{0,14}$/;
/** số ngoại tệ (tối đa 2 số lẻ) và tỷ giá (VND / 1 đơn vị, tối đa 4 số lẻ) */
const FOREIGN = /^\d{1,13}(\.\d{1,2})?$/;
const RATE = /^\d{1,9}(\.\d{1,4})?$/;
const CURRENCIES = ['VND', ...AR_FX_CURRENCIES];
const isFx = (o: { currency?: string }) => !!o.currency && o.currency !== 'VND';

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
  /** Phase 141: đồng tiền lập hoá đơn công nợ mới */
  @IsOptional() @IsIn(CURRENCIES) billingCurrency?: string;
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
  /** VND (phiếu thu VND) */
  @ValidateIf((o) => o.foreignAmount === undefined) @Matches(VND) amount?: string;
  /** Phase 141: số ngoại tệ cấn trừ (phiếu thu ngoại tệ) */
  @IsOptional() @Matches(FOREIGN, { message: 'Số ngoại tệ tối đa 2 số lẻ' }) foreignAmount?: string;
}
export class ReceiptDto {
  @IsUUID() agentId!: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsIn(['CASH', 'BANK']) method!: 'CASH' | 'BANK';
  @ValidateIf((o) => !isFx(o)) @Matches(VND, { message: 'Số tiền là số nguyên VND dương' }) amount?: string;
  /** Phase 141: thu bằng ngoại tệ: số ngoại tệ và tỷ giá lúc thu (bỏ trống = tỷ giá kế toán nhập cho ngày thu) */
  @IsOptional() @IsIn(CURRENCIES) currency?: string;
  @ValidateIf(isFx) @Matches(FOREIGN, { message: 'Số ngoại tệ tối đa 2 số lẻ' }) foreignAmount?: string;
  @IsOptional() @ValidateIf(isFx) @Matches(RATE, { message: 'Tỷ giá tối đa 4 số lẻ' }) settledFxRate?: string;
  @Matches(DATE) date!: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsBoolean() autoApply?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationLine) allocations?: AllocationLine[];
}
export class ApplyDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AllocationLine) allocations!: AllocationLine[];
}
/** Huỷ phiếu thu: ngày ghi bút toán đảo và lý do (lưu nhật ký) */
export class CancelReceiptDto {
  @Matches(DATE) postingDate!: string;
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}
/** Nhận một khoản thu đối tác đã ghi ở màn Kế toán (chưa có phiếu thu công nợ) thành phiếu thu gắn với đúng chứng từ đó */
export class AdoptReceiptDto {
  @IsUUID() glEntryId!: string;
  @IsOptional() @IsBoolean() autoApply?: boolean;
}
export class TransferItem {
  @IsUUID() folioId!: string;
  @IsOptional() @IsUUID() agentId?: string;
}
export class TransferDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => TransferItem) items!: TransferItem[];
}
/** Phase 141: chuyển hoá đơn công nợ VND còn mở, chưa cấn trừ sang ngoại tệ */
export class FxConvertDto {
  @IsIn(AR_FX_CURRENCIES) currency!: string;
  @IsOptional() @Matches(RATE, { message: 'Tỷ giá tối đa 4 số lẻ' }) invoicedFxRate?: string;
  /** lý do (đối tác đề nghị thanh toán bằng ngoại tệ…) ghi vào nhật ký */
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}
export class FxRevaluationQuery {
  @IsOptional() @Matches(DATE) asOf?: string;
}
