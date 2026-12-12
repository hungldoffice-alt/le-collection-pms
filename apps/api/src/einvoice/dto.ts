import { BuyerType, EInvoiceStatus } from '@lc/db';
import { EINVOICE_TAX_CATEGORIES } from '@lc/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, NotEquals, ValidateNested } from 'class-validator';

const MST = /^(\d{10}(-\d{3})?|\d{12})$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Thông tin người mua. Người tiêu dùng không cung cấp thì để CONSUMER ("Bán cho người tiêu dùng"). */
export class BuyerDto {
  @IsIn(Object.values(BuyerType)) buyerType: BuyerType;
  @IsOptional() @IsString() @MaxLength(200) buyerName?: string;
  @IsOptional() @IsString() @MaxLength(300) buyerCompany?: string;
  @IsOptional() @Matches(MST, { message: 'Mã số thuế gồm 10 số, 10-3 số hoặc 12 số' }) buyerTaxCode?: string;
  @IsOptional() @IsString() @MaxLength(400) buyerAddress?: string;
  @IsOptional() @Matches(/^\d{12}$/, { message: 'Số định danh cá nhân gồm 12 số' }) buyerIdNumber?: string;
  @IsOptional() @Matches(/^[A-Z0-9]{5,20}$/i, { message: 'Số hộ chiếu không hợp lệ' }) buyerPassport?: string;
  @IsOptional() @Matches(/^[A-Z]{2}$/, { message: 'Quốc tịch theo mã 2 chữ (VN, US…)' }) buyerNationality?: string;
  @IsOptional() @Matches(/^\d{7}$/, { message: 'Mã đơn vị quan hệ ngân sách gồm 7 số' }) buyerBudgetCode?: string;
  @IsOptional() @IsEmail() buyerEmail?: string;
}

export class ReplaceDto extends BuyerDto {
  @IsString() @MinLength(5) @MaxLength(500) reason: string;
}

export class AdjustLineDto {
  @IsString() @MinLength(2) @MaxLength(300) name: string;
  @IsOptional() @IsString() @MaxLength(20) unit?: string;
  @IsInt() @NotEquals(0) @Min(-9999) @Max(9999) quantity: number;
  /** Đơn giá chưa thuế, VND, có thể âm khi điều chỉnh giảm */
  @Matches(/^-?\d{1,13}$/) unitPrice: string;
  @IsIn([0, 500, 800, 1000]) vatBp: number;
  /** Phase 93: nhóm thuế của dòng điều chỉnh (mặc định Dịch vụ khác) */
  @IsOptional() @IsIn(EINVOICE_TAX_CATEGORIES as unknown as string[]) taxCategory?: string;
}

export class AdjustDto {
  @IsString() @MinLength(5) @MaxLength(500) reason: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => AdjustLineDto) lines: AdjustLineDto[];
}

export class ListQuery {
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsOptional() @IsIn(Object.values(EInvoiceStatus)) status?: EInvoiceStatus;
  @IsOptional() @IsIn(['csv', 'xlsx']) format?: 'csv' | 'xlsx';
}

export class CompanyDto {
  @IsString() @MinLength(3) @MaxLength(300) name: string;
  @Matches(/^\d{10}(-\d{3})?$/, { message: 'Mã số thuế gồm 10 số hoặc 10-3 số' }) taxCode: string;
  @IsString() @MinLength(5) @MaxLength(400) address: string;
  @IsOptional() @IsString() @MaxLength(50) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(300) bankInfo?: string;
  @IsOptional() @IsString() @MaxLength(300) nameEn?: string;
  @IsOptional() @IsString() @MaxLength(120) shortName?: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  @IsOptional() @IsString() @MaxLength(120) legalRep?: string;
  @IsOptional() @IsString() @MaxLength(80) legalRepTitle?: string;
  @IsOptional() @Matches(/^\d{0,15}$/, { message: 'Vốn điều lệ là số nguyên VND' }) charterCapital?: string;
  @IsOptional() @IsString() @MaxLength(200) regAuthority?: string;
  @IsOptional() @Matches(/^(\d{4}-\d{2}-\d{2})?$/, { message: 'Ngày đăng ký lần đầu dạng YYYY-MM-DD' }) regFirstDate?: string;
  @IsOptional() @IsInt() @Min(0) @Max(999) regChangeNo?: number | null;
  @IsOptional() @Matches(/^(\d{4}-\d{2}-\d{2})?$/, { message: 'Ngày thay đổi dạng YYYY-MM-DD' }) regChangeDate?: string;
}

export class SeriesDto {
  @Matches(/^[A-Z]{2}$/, { message: 'Hai chữ cái in hoa, ví dụ GD' }) suffix: string;
  @IsOptional() @IsIn(['DEMO', 'VNPT']) provider?: string;
  /** Mẫu số đăng ký trên VNPT (vd 1/001); để trống thì dùng mẫu số 1 */
  @IsOptional() @IsString() @MaxLength(20) @Matches(/^[0-9A-Za-z/]*$/, { message: 'Mẫu số chỉ gồm chữ, số và dấu /' }) providerPattern?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class EmailDto {
  @IsOptional() @IsEmail() to?: string;
}
