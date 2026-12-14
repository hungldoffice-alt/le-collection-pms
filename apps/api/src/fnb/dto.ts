import { FnbSettlement, OutletKind } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

/** Khu chế biến nhận phiếu bếp */
export const STATIONS = ['KITCHEN', 'COLD', 'PASTRY', 'BAR'] as const;

const MONEY = /^\d{1,12}$/;
export const FNB_DEPARTMENTS = ['FB_FOOD', 'FB_BEVERAGE', 'FB_ALCOHOL'] as const;

export class CreateOutletDto {
  @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'code chỉ gồm chữ in hoa, số, gạch dưới' }) code: string;
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @IsEnum(OutletKind) kind?: OutletKind;
}

export class CreateMenuItemDto {
  @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'code chỉ gồm chữ in hoa, số, gạch dưới' }) code: string;
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsString() @MinLength(2) @MaxLength(40) category: string;
  @IsIn(FNB_DEPARTMENTS) department: string;
  @Matches(MONEY, { message: 'price là số nguyên VND' }) price: string;
  @IsOptional() @IsIn(STATIONS) station?: string;
}

export class UpdateMenuItemDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(40) category?: string;
  @IsOptional() @IsIn(FNB_DEPARTMENTS) department?: string;
  @IsOptional() @Matches(MONEY, { message: 'price là số nguyên VND' }) price?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsIn(STATIONS) station?: string | null;
}

export class OpenCheckDto {
  @IsOptional() @IsUUID() tableId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(200) covers?: number;
  @IsOptional() @IsString() @MaxLength(120) guestName?: string;
  /** Khách đang lưu trú: để ghi tiền vào phòng khi tính tiền */
  @IsOptional() @IsUUID() reservationId?: string;
}

export class OrderLineDto {
  @IsUUID() menuItemId: string;
  @IsInt() @Min(1) @Max(99) quantity: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
  /** Lượt phục vụ: 0 gọi ngay, 1 khai vị, 2 món chính, 3 tráng miệng */
  @IsOptional() @IsInt() @Min(0) @Max(5) course?: number;
  /** Giữ món, chưa báo bếp cho tới khi gọi lượt */
  @IsOptional() @IsBoolean() hold?: boolean;
}

export class FireDto {
  @IsInt() @Min(0) @Max(5) course: number;
}

export class AddItemsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => OrderLineDto) items: OrderLineDto[];
}

export class VoidDto {
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
}

/** Huỷ order chưa có món: lý do không bắt buộc (mặc định "Mở nhầm / khách không gọi món") */
export class CancelCheckDto {
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class DiscountDto {
  @IsInt() @Min(0) @Max(50) pct: number;
  @ValidateIf((o) => o.pct > 0) @IsString() @MinLength(10, { message: 'Lý do giảm giá tối thiểu 10 ký tự' }) @MaxLength(120) note?: string;
}

export class TransferDto {
  @IsUUID() tableId: string;
}

export class SettleDto {
  @IsEnum(FnbSettlement) settlement: FnbSettlement;
  @IsOptional() @IsUUID() reservationId?: string;
  /** Phase 131: số điện thoại khách thành viên của bill lẻ (tích điểm, trả bằng điểm) */
  @IsOptional() @IsString() @MaxLength(20) memberPhone?: string;
}

export class SplitLine {
  @IsUUID() itemId: string;
  @IsInt() @Min(1) @Max(999) quantity: number;
}

/** Tách bill: các món (và số lượng) chuyển sang order mới */
export class SplitDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SplitLine) items: SplitLine[];
}

export class MergeDto {
  /** order sẽ gộp vào order trên đường dẫn */
  @IsUUID() fromCheckId: string;
}

export const POS_METHODS = ['CASH', 'CARD', 'BANK_TRANSFER', 'EWALLET', 'CITY_LEDGER', 'GIFT_VOUCHER', 'LOYALTY'] as const;
export class TenderLine {
  @IsIn(POS_METHODS) method: (typeof POS_METHODS)[number];
  /** CITY_LEDGER: đối tác nhận công nợ (bill tính cho công ty, đoàn, đại lý) */
  @IsOptional() @IsUUID() agentId?: string;
  @Matches(MONEY, { message: 'amount là số nguyên VND' }) amount: string;
  @IsOptional() @IsString() @MaxLength(80) reference?: string;
  /** GIFT_VOUCHER: mã phiếu quà tặng */
  @IsOptional() @IsString() @MaxLength(40) voucherCode?: string;
}

/** Thanh toán tại quầy nhiều hình thức: tiền khách đưa có thể dư (chỉ phần tiền mặt), hệ thống tính tiền thối */
export class PayDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => TenderLine) payments: TenderLine[];
  /** Phase 131: số điện thoại khách thành viên (bill lẻ): tích điểm khi đóng bill, bắt buộc khi trả bằng điểm */
  @IsOptional() @IsString() @MaxLength(20) memberPhone?: string;
}

export class OpenShiftDto {
  @Matches(MONEY, { message: 'openingFloat là số nguyên VND' }) openingFloat: string;
  @IsOptional() @IsUUID() outletId?: string;
  /** Phase 87: id các việc bàn giao HIGH / URGENT người nhận ca đã đọc (bắt buộc với ca lễ tân) */
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) ackLogEntryIds?: string[];
}

export class CloseShiftDto {
  @Matches(MONEY, { message: 'countedCash là số nguyên VND' }) countedCash: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class TicketDoneDto {
  /** false = mở lại phiếu đã bấm xong nhầm */
  @IsOptional() @IsBoolean() done?: boolean;
}

/** Phase 44: định mức nguyên liệu (BOM) cho một món */
export class RecipeLineDto {
  @IsUUID() itemId!: string;
  @Matches(/^\d{1,9}(\.\d{1,4})?$/, { message: 'Định lượng là số dương, tối đa 4 chữ số thập phân' })
  qty!: string;
}
export class RecipeDto {
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => RecipeLineDto)
  lines!: RecipeLineDto[];
}
