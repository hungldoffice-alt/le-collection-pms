import { PaymentMethod } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { POSTABLE_DEPARTMENTS } from '@lc/shared';

export class PostChargeDto {
  @IsIn(POSTABLE_DEPARTMENTS) department: string;
  /** Số tiền khách trả (đã gồm phí phục vụ và VAT), VND nguyên dạng chuỗi */
  @Matches(/^\d{1,15}$/, { message: 'gross phải là số nguyên VND dương' }) gross: string;
  @IsString() @MinLength(1) description: string;
  @IsOptional() @IsInt() @Min(1) @Max(999) quantity?: number;
}

const MONEY_REASON_MSG = { message: 'Lý do tối thiểu 10 ký tự (ghi rõ để kiểm soát đối chiếu)' };

export class RebateDto {
  @IsString() @MinLength(10, MONEY_REASON_MSG) reason: string;
  /** Bỏ trống = hoàn toàn bộ dòng */
  @IsOptional() @Matches(/^\d{1,15}$/) amount?: string;
}

/** Ngoại tệ nhận thanh toán */
export const FOREIGN_CURRENCIES = ['USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD'] as const;

export const CARD_SCHEMES = ['VISA', 'MASTERCARD', 'JCB', 'AMEX', 'UNIONPAY', 'NAPAS'];

export class PaymentDto {
  @IsEnum(PaymentMethod) method: PaymentMethod;
  /** Số nguyên VND; âm = hoàn tiền. Thu ngoại tệ thì bỏ trống: máy chủ quy đổi theo tỷ giá ngày. */
  @ValidateIf((o: PaymentDto) => !o.currency || o.currency === 'VND')
  @Matches(/^-?\d{1,15}$/, { message: 'amount phải là số nguyên VND' })
  amount: string;
  /** Thu ngoại tệ: mã tiền (USD, EUR…) và số tiền ngoại tệ (tối đa 2 số lẻ, âm = hoàn) */
  @IsOptional() @IsIn(['VND', ...FOREIGN_CURRENCIES]) currency?: string;
  @ValidateIf((o: PaymentDto) => !!o.currency && o.currency !== 'VND')
  @Matches(/^-?\d{1,12}(\.\d{1,2})?$/, { message: 'foreignAmount phải là số, tối đa 2 số lẻ' })
  foreignAmount?: string;
  /**
   * Thẻ / chuyển khoản ngoại tệ: số VND ngân hàng thực ghi có (tỷ giá thanh toán). Bỏ trống = quy đổi theo tỷ giá ngày.
   * Tỷ giá suy ra phải trong khoảng ±5% tỷ giá ngày, nếu không là nhập nhầm.
   */
  @IsOptional() @Matches(/^-?\d{1,15}$/, { message: 'vndAmount phải là số nguyên VND' }) vndAmount?: string;
  @IsOptional() @IsString() reference?: string;
  /** CITY_LEDGER: đối tác nhận công nợ; bỏ trống = đối tác của đặt phòng */
  @IsOptional() @IsUUID() agentId?: string;
  /** GIFT_VOUCHER: mã phiếu quà tặng khách đưa */
  @IsOptional() @IsString() @MaxLength(40) voucherCode?: string;
  /** Tiền đặt cọc nhận trước ngày đến */
  @IsOptional() @IsBoolean() isDeposit?: boolean;
  /** Bắt buộc khi hoàn tiền mặt (số âm, CASH): tối thiểu 10 ký tự, ghi nhật ký */
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
  /** Phase 58: loại thẻ (để ước tính phí cà thẻ, đối soát) */
  @IsOptional() @IsIn(CARD_SCHEMES) cardScheme?: string;
  /** Phase 157: LOYALTY vượt trần dùng điểm trong ngày: người có LOY.VELOCITY cho phép, ghi lý do (reason ≥ 10 ký tự) */
  @IsOptional() @IsBoolean() loyaltyVelocityOverride?: boolean;
}

export class VoidDto {
  @IsString() @MinLength(10, MONEY_REASON_MSG) reason: string;
}

/** Nhật ký in folio giao khách: ngôn ngữ bản in */
export class PrintLogDto {
  @IsOptional() @IsIn(['vi', 'en', 'both']) lang?: 'vi' | 'en' | 'both';
}

/** Chuyển dòng phát sinh / thanh toán sang folio khác cùng cơ sở (folio khác của khách, folio công ty, folio tổng đoàn, phòng khác). */
export class TransferDto {
  @IsUUID() toFolioId: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) lineIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) paymentIds?: string[];
  @IsOptional() @IsString() reason?: string;
}

export class SettlePayment {
  @IsUUID() folioId: string;
  @IsEnum(PaymentMethod) method: PaymentMethod;
  @Matches(/^-?\d{1,15}$/, { message: 'amount phải là số nguyên VND' }) amount: string;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsUUID() agentId?: string;
  @IsOptional() @IsString() @MaxLength(40) voucherCode?: string;
}

/** Trả phòng một bước: ghi các khoản thanh toán (nhiều hình thức, nhiều folio) rồi trả phòng trong cùng giao dịch. */
export class CheckOutDto {
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => SettlePayment) payments?: SettlePayment[];
  /** Phase 30: đã xem các sự cố chưa xử lý của khách và vẫn cho trả phòng */
  @IsOptional() @IsBoolean() ackOpenIncidents?: boolean;
  /** Miễn tiền phòng của các đêm chưa ghi (khách đi trước kiểm toán đêm): bắt buộc lý do, ghi nhật ký nhạy cảm */
  @IsOptional() @IsString() @MinLength(10, MONEY_REASON_MSG) @MaxLength(300) waiveRoomNightReason?: string;
}

/** Ghi tiền phòng của các đêm chưa ghi trước khi trả phòng: đủ, hoặc một phần kèm lý do */
export class RoomNightChargeDto {
  @IsIn(['FULL', 'PARTIAL'], { message: 'Chọn thu đủ hoặc thu một phần' }) mode: 'FULL' | 'PARTIAL';
  @ValidateIf((o: RoomNightChargeDto) => o.mode === 'PARTIAL') @Matches(/^\d{1,15}$/, { message: 'Số tiền là số nguyên VND' }) amount?: string;
  @ValidateIf((o: RoomNightChargeDto) => o.mode === 'PARTIAL') @IsString() @MinLength(10, MONEY_REASON_MSG) @MaxLength(300) reason?: string;
}

/** Folio điều chỉnh sau trả phòng: chỉ quản lý, kế toán; lý do bắt buộc */
export class AdjustmentFolioDto {
  @IsString() @MinLength(10, { message: 'Lý do tối thiểu 10 ký tự' }) @MaxLength(300) reason: string;
}

/** Dòng điều chỉnh trên folio điều chỉnh: số dương (thu thêm) hoặc âm (giảm), VND đã gồm phí và thuế */
export class AdjustmentChargeDto {
  @IsIn(POSTABLE_DEPARTMENTS) department: string;
  @Matches(/^-?\d{1,15}$/, { message: 'Số tiền là số nguyên VND, âm để giảm' }) gross: string;
  @IsString() @MinLength(3) @MaxLength(200) description: string;
  /** Ngày khách dùng dịch vụ (trong kỳ ở): quyết định thuế suất. Bỏ trống = đêm cuối của kỳ ở */
  @IsOptional() @IsDateString() serviceDate?: string;
}

export class AddFolioDto {
  @IsString() @MinLength(2) label: string;
}

export class FxAdjustDto {
  @IsString() @MinLength(10, { message: 'Lý do tối thiểu 10 ký tự' }) @MaxLength(300) reason: string;
}
