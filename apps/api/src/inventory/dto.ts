import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { StockGroup } from '@lc/db';
import { BUDGET_DEPTS } from '@lc/shared';

/** Số lượng dạng chuỗi thập phân tối đa 4 số lẻ (kg, lít…) */
const QTY = /^\d{1,12}(\.\d{1,4})?$/;
const MONEY = /^\d{1,15}$/;
const ACCOUNT = /^\d{3,6}$/;
export const STOCK_GROUPS = Object.values(StockGroup);
export const INVENTORY_ACCOUNTS = ['152', '153', '156'];
/** TK ghi Nợ khi xuất dùng: giá vốn, chi phí bán hàng, quản lý, chi phí trả trước (CCDC phân bổ) */
export const ISSUE_PREFIXES = ['632', '641', '642', '242', '811'];
export const PAY_METHODS = ['SUPPLIER', 'CASH', 'BANK'] as const;

export class StockItemDto {
  @IsString() @Matches(/^[A-Z0-9_.-]{2,30}$/, { message: 'Mã hàng: chữ in hoa, số, dấu - _ . (2–30 ký tự)' }) code!: string;
  @IsString() @MinLength(2) @MaxLength(200) name!: string;
  @IsString() @MinLength(1) @MaxLength(20) unit!: string;
  @IsIn(STOCK_GROUPS) group!: StockGroup;
  @IsOptional() @IsIn(INVENTORY_ACCOUNTS) inventoryAccount?: string;
  @IsOptional() @Matches(ACCOUNT) expenseAccount?: string;
  @IsOptional() @Matches(QTY) reorderLevel?: string;
  /** Phase 25: định mức mỗi phòng có khách (CPOR) */
  @IsOptional() @Matches(QTY) parPerOccRoom?: string;
  /** Phase 44: hàng có hạn dùng (nhập ghi hạn, xuất hết hạn trước) */
  @IsOptional() @IsBoolean() perishable?: boolean;
  /** Phase 73: số ngày hàng đi đường ra đảo */
  @IsOptional() @IsInt() @Min(0) @Max(60) transitLeadDays?: number;
}
export class UpdateStockItemDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(20) unit?: string;
  @IsOptional() @IsIn(STOCK_GROUPS) group?: StockGroup;
  @IsOptional() @Matches(ACCOUNT) expenseAccount?: string;
  @IsOptional() @Matches(QTY) reorderLevel?: string | null;
  @IsOptional() @Matches(QTY) parPerOccRoom?: string | null;
  @IsOptional() @IsBoolean() perishable?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(60) transitLeadDays?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class WarehouseDto {
  @IsString() @Matches(/^[A-Z0-9_-]{2,30}$/) code!: string;
  @IsString() propertyId!: string;
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
}

export class DocLineDto {
  @IsUUID() itemId!: string;
  /** Nhập/xuất/chuyển: số lượng > 0. Kiểm kê: số lượng thực tế đếm được (>= 0). */
  @Matches(QTY) qty!: string;
  /** Chỉ phiếu nhập: đơn giá chưa thuế */
  @IsOptional() @Matches(MONEY) unitPrice?: string;
  @IsOptional() @IsUUID() poLineId?: string;
  /** Phase 44: phiếu nhập hàng có hạn dùng: số lô (tuỳ chọn) và hạn dùng (bắt buộc với mặt hàng có hạn) */
  @IsOptional() @IsString() @MaxLength(40) lotNo?: string;
  @IsOptional() @IsDateString() expiryDate?: string;
}

export class StockDocDto {
  @IsIn(['RECEIPT', 'ISSUE', 'TRANSFER', 'COUNT']) type!: 'RECEIPT' | 'ISSUE' | 'TRANSFER' | 'COUNT';
  @IsUUID() warehouseId!: string;
  @IsOptional() @IsUUID() toWarehouseId?: string;
  /** Mặc định = ngày kinh doanh của cơ sở */
  @IsOptional() @IsDateString() docDate?: string;
  @IsString() @MinLength(2) @MaxLength(300) description!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => DocLineDto) lines!: DocLineDto[];
  // phiếu nhập
  @IsOptional() @IsIn(PAY_METHODS) payMethod?: (typeof PAY_METHODS)[number];
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsString() @MaxLength(20) invoiceSerial?: string;
  @IsOptional() @IsString() @Matches(/^\d{1,12}$/) invoiceNo?: string;
  @IsOptional() @IsDateString() invoiceDate?: string;
  /** null / bỏ trống = không có hoá đơn GTGT hoặc hàng không chịu thuế */
  @IsOptional() @IsInt() @Min(0) @Max(1000) vatRateBp?: number;
  /** Tiền thuế theo hoá đơn, nếu khác tính toán do làm tròn */
  @IsOptional() @Matches(MONEY) vat?: string;
  // phiếu xuất
  @IsOptional() @Matches(ACCOUNT) expenseAccount?: string;
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
}

export class CancelDocDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export class PrLineDto {
  @IsUUID() itemId!: string;
  @Matches(QTY) qty!: string;
  @IsOptional() @Matches(MONEY) estPrice?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
export class PurchaseRequestDto {
  @IsString() propertyId!: string;
  @IsIn([...BUDGET_DEPTS]) department!: string;
  @IsOptional() @IsDateString() neededBy?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => PrLineDto) lines!: PrLineDto[];
  /** Phase 139: cơ sở cùng cụm còn hàng chuyển được mà vẫn mua ngoài: lý do (hàng không đạt, cần gấp, khác quy cách…) */
  @IsOptional() @IsString() @MinLength(10) @MaxLength(300) transferOverrideReason?: string;
  /** Phase 147: yêu cầu mua cho dự án cải tạo / đầu tư (capex) thì đối chiếu danh mục quy chuẩn thương hiệu */
  @IsOptional() @IsUUID() capexProjectId?: string;
  /** Phase 147: dự án cải tạo có mặt hàng lệch quy chuẩn: lý do (hết mẫu, thay thế tạm, chủ đầu tư yêu cầu…) */
  @IsOptional() @IsString() @MinLength(10) @MaxLength(300) offSpecReason?: string;
}
export class BudgetOverrideDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsString() @MinLength(10) @MaxLength(300) reason!: string;
}
export class BudgetEnvelopeDto {
  @IsString() @MaxLength(40) propertyId!: string;
  @IsIn([...BUDGET_DEPTS]) department!: string;
  @IsIn(['MONTH', 'QUARTER']) periodKind!: 'MONTH' | 'QUARTER';
  @IsDateString() periodStart!: string;
  @Matches(MONEY) amount!: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class QuoteDto {
  @IsUUID() supplierId!: string;
  @Matches(MONEY) total!: string;
  @IsOptional() @IsDateString() validUntil?: string;
  @IsOptional() @IsString() @MaxLength(80) reference?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class SoleSourceDto {
  @IsString() @MaxLength(40) propertyId!: string;
  @IsUUID() supplierId!: string;
  @IsOptional() @IsUUID() requestId?: string;
  @Matches(MONEY) maxAmount!: string;
  @IsString() @MinLength(20) @MaxLength(500) reason!: string;
}
export class SoleSourceDecideDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class DecideDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class PoLineDto {
  @IsUUID() itemId!: string;
  @Matches(QTY) qty!: string;
  @Matches(MONEY) unitPrice!: string;
}
export class PurchaseOrderDto {
  @IsUUID() supplierId!: string;
  @IsUUID() warehouseId!: string;
  @IsOptional() @IsUUID() requestId?: string;
  @IsOptional() @IsDateString() expectedDate?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1000) vatRateBp?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => PoLineDto) lines!: PoLineDto[];
  /** Phase 113: đơn vượt ngân sách bộ phận, người có quyền duyệt vượt ghi lý do */
  @IsOptional() @IsString() @MaxLength(300) budgetOverrideReason?: string;
  /** Phase 115: ngoại lệ một nguồn đã duyệt, hoặc lý do không chọn báo giá thấp nhất */
  @IsOptional() @IsUUID() soleSourceExceptionId?: string;
  @IsOptional() @IsString() @MaxLength(300) rfqJustification?: string;
}
export class ReceiveLineDto {
  @IsUUID() poLineId!: string;
  @Matches(QTY) qty!: string;
  /** Giá thực tế theo hoá đơn nếu khác giá đặt */
  @IsOptional() @Matches(MONEY) unitPrice?: string;
  /** Phase 44: lô và hạn dùng (bắt buộc với hàng có hạn dùng) */
  @IsOptional() @IsString() @MaxLength(40) lotNo?: string;
  @IsOptional() @IsDateString() expiryDate?: string;
  /** Phase 115: số trả lại nhà cung cấp (hàng lỗi, sai quy cách), không nhập kho */
  @IsOptional() @Matches(QTY) rejectedQty?: string;
  @IsOptional() @IsString() @MaxLength(200) rejectNote?: string;
}
export class ReceiveDto {
  @IsOptional() @IsDateString() docDate?: string;
  @IsOptional() @IsString() @MaxLength(20) invoiceSerial?: string;
  @IsOptional() @IsString() @Matches(/^\d{1,12}$/) invoiceNo?: string;
  @IsOptional() @IsDateString() invoiceDate?: string;
  /** Thuế suất trên hoá đơn khi khác thuế suất ghi ở đơn mua (đơn lập trước khi đổi thuế) */
  @IsOptional() @IsInt() @Min(0) @Max(1000) vatRateBp?: number;
  @IsOptional() @Matches(MONEY) vat?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ReceiveLineDto) lines!: ReceiveLineDto[];
}
