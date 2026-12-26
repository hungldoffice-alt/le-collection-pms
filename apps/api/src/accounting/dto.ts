import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^\d{1,15}$/;

export class EntryLineInput {
  @Matches(/^\d{3,10}$/) accountCode: string;
  @IsOptional() @Matches(VND, { message: 'debit là số nguyên VND' }) debit?: string;
  @IsOptional() @Matches(VND, { message: 'credit là số nguyên VND' }) credit?: string;
  @IsOptional() @IsString() @MaxLength(250) description?: string;
  @IsOptional() @IsIn(['AGENT', 'EMPLOYEE', 'GUEST', 'SUPPLIER']) partnerType?: string;
  @IsOptional() @IsString() @MaxLength(60) partnerId?: string;
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
}

export class ManualEntryDto {
  @IsIn(['PT', 'PC', 'BC', 'BN', 'TH']) voucherType: 'PT' | 'PC' | 'BC' | 'BN' | 'TH';
  @Matches(DATE) postingDate: string;
  @IsOptional() @Matches(DATE) docDate?: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsString() @MinLength(3) @MaxLength(300) description: string;
  @IsOptional() @IsString() @MaxLength(150) counterparty?: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => EntryLineInput) lines: EntryLineInput[];
}

export class ReverseDto {
  @Matches(DATE) postingDate: string;
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
}

export class CreateAccountDto {
  @Matches(/^\d{4,10}$/) code: string;
  @Matches(/^\d{3,9}$/) parentCode: string;
  @IsString() @MinLength(2) @MaxLength(150) name: string;
}

export class RangeQuery {
  /** csv (nhập phần mềm khác) hoặc xlsx (Excel chuẩn có tiêu đề) */
  @IsOptional() @IsIn(['csv', 'xlsx']) format?: 'csv' | 'xlsx';
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsOptional() @IsString() propertyId?: string;
}

export class JournalQuery extends RangeQuery {
  @IsOptional() @IsIn(['PT', 'PC', 'BC', 'BN', 'NA', 'KC', 'TH']) type?: 'PT' | 'PC' | 'BC' | 'BN' | 'NA' | 'KC' | 'TH';
}

export class LedgerQuery extends RangeQuery {
  @Matches(/^\d{3,10}$/) account: string;
}

export class ReopenDto {
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
}

// ------------------------------------------------------------ công nợ

const PARTNER_ACCOUNTS = ['131', '331', '334', '1388', '3388', '141'];

export class SupplierDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã NCC: chữ in hoa, số, _ -' }) code: string;
  @IsString() @MinLength(2) @MaxLength(200) name: string;
  @IsOptional() @Matches(/^\d{10}(-\d{3})?$/, { message: 'MST 10 số hoặc 10-3 số' }) taxCode?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) email?: string;
  @IsOptional() @IsString() @MaxLength(120) bankAccount?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class PurchaseInvoiceDto {
  @IsUUID() supplierId: string;
  @IsString() propertyId: string;
  @IsString() @MinLength(1) @MaxLength(20) serial: string;
  @Matches(/^\d{1,10}$/, { message: 'Số hoá đơn chỉ gồm chữ số' }) invoiceNo: string;
  @Matches(DATE) invoiceDate: string;
  @IsOptional() @Matches(DATE) postingDate?: string;
  @IsOptional() @Matches(DATE) dueDate?: string;
  @IsString() @MinLength(3) @MaxLength(300) description: string;
  @Matches(/^\d{3,10}$/) expenseAccount: string;
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
  @Matches(VND, { message: 'net là số nguyên VND' }) net: string;
  /** 0, 500, 800, 1000 (‰ x10); bỏ trống = không chịu thuế */
  @IsOptional() @IsIn([0, 500, 800, 1000]) vatRateBp?: number;
  /** Tiền thuế ghi trên hoá đơn; bỏ trống = tự tính */
  @IsOptional() @Matches(VND) vat?: string;
  /** Phase 49: hoá đơn của đơn mua nào (đối chiếu 3 chiều với đơn mua và phiếu nhập kho) */
  @IsOptional() @IsUUID() purchaseOrderId?: string;
}

/** Phase 49: quản lý ký duyệt chênh lệch đối chiếu 3 chiều */
export class ApproveVarianceDto {
  @IsString() @MinLength(10) @MaxLength(500) reason: string;
}

export class MatchQuery {
  @IsOptional() @IsIn(['VARIANCE', 'VARIANCE_APPROVED', 'MATCHED', 'NOT_APPLICABLE']) status?: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsUUID() supplierId?: string;
}

export class CancelInvoiceDto {
  @Matches(DATE) postingDate: string;
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
}

export class InvoiceQuery {
  /** csv (nhập phần mềm khác) hoặc xlsx (Excel chuẩn có tiêu đề) */
  @IsOptional() @IsIn(['csv', 'xlsx']) format?: 'csv' | 'xlsx';
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsUUID() supplierId?: string;
}

/** Trả tiền nhà cung cấp (giảm 331). AGENT vẫn qua được bước kiểm tra dữ liệu để máy chủ trả lời rõ: thu tiền đối tác lập phiếu thu ở Công nợ phải thu */
export class SettlementDto {
  @IsIn(['AGENT', 'SUPPLIER']) partnerType: 'AGENT' | 'SUPPLIER';
  @IsUUID() partnerId: string;
  @IsIn(['CASH', 'BANK']) method: 'CASH' | 'BANK';
  @Matches(/^[1-9]\d{0,14}$/, { message: 'Số tiền là số nguyên VND dương' }) amount: string;
  @Matches(DATE) postingDate: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  /** Phase 49: các hoá đơn được trả bằng khoản chi này (trả NCC); hoá đơn lệch đối chiếu chưa duyệt thì bị chặn */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) purchaseInvoiceIds?: string[];
  /** Phase 96: số chứng từ chuyển khoản (bắt buộc khi trả hoá đơn từ 5 triệu qua ngân hàng) */
  @IsOptional() @IsString() @MaxLength(80) nonCashPaymentRef?: string;
  /** Phase 96: xác nhận trả tiền mặt hoá đơn từ 5 triệu (mất khấu trừ thuế) */
  @IsOptional() @IsBoolean() acknowledgeCashNonDeductible?: boolean;
  /** Xác nhận vẫn trả các hoá đơn đã chọn dù sổ cái cho thấy nhà cung cấp đang có tiền đã trả chưa gắn hoá đơn (dấu hiệu trả trùng) */
  @IsOptional() @IsBoolean() acknowledgeUnlinkedPayment?: boolean;
}

/** Ghi nhận hoá đơn đã trả bằng một khoản chi đã ghi từ trước (trả trước, trả theo cách cũ không chỉ rõ hoá đơn, trả nhiều lần) */
export class AttachInvoicesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('all', { each: true }) purchaseInvoiceIds: string[];
  @IsOptional() @IsString() @MaxLength(80) nonCashPaymentRef?: string;
  @IsOptional() @IsBoolean() acknowledgeCashNonDeductible?: boolean;
}

export class SupplierPayablesQuery {
  @IsOptional() @IsString() propertyId?: string;
}

export class NonCashRefDto {
  @IsString() @MinLength(4) @MaxLength(80) ref: string;
  @Matches(DATE) paidAt: string;
}

export class PartnerQuery {
  /** csv (nhập phần mềm khác) hoặc xlsx (Excel chuẩn có tiêu đề) */
  @IsOptional() @IsIn(['csv', 'xlsx']) format?: 'csv' | 'xlsx';
  @IsIn(PARTNER_ACCOUNTS) account: string;
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsOptional() @IsString() propertyId?: string;
}

export class PartnerLedgerQuery extends PartnerQuery {
  @IsOptional() @IsIn(['AGENT', 'EMPLOYEE', 'GUEST', 'SUPPLIER', 'NONE']) partnerType?: string;
  @IsOptional() @IsString() partnerId?: string;
}

export class AgingQuery {
  @IsIn(['131', '331']) account: string;
  @Matches(DATE) asOf: string;
  @IsOptional() @IsString() propertyId?: string;
}

export class UpdateSupplierDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) name?: string;
  @IsOptional() @Matches(/^\d{10}(-\d{3})?$/, { message: 'MST 10 số hoặc 10-3 số' }) taxCode?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) email?: string;
  @IsOptional() @IsString() @MaxLength(120) bankAccount?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class AsOfQuery {
  /** csv (nhập phần mềm khác) hoặc xlsx (Excel chuẩn có tiêu đề) */
  @IsOptional() @IsIn(['csv', 'xlsx']) format?: 'csv' | 'xlsx';
  @Matches(DATE) asOf: string;
  @IsOptional() @IsString() propertyId?: string;
}
