import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { MealPlan } from '@lc/db';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^-?\d{1,15}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const FX_AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
const FX_RATE = /^\d{1,9}(\.\d{1,4})?$/;
/** Tiền tệ gốc của đặt phòng OTA (Phase 34) */
export const SOURCE_CURRENCIES = ['USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD'] as const;

export class GuestInput {
  @IsString() @MinLength(2) fullName: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() nationality?: string;
  /** Từ quét CCCD / hộ chiếu: lưu vào hồ sơ khách mới, hoặc điền chỗ trống của hồ sơ cũ */
  @IsOptional() @IsIn(['CCCD', 'PASSPORT', 'OTHER']) idType?: 'CCCD' | 'PASSPORT' | 'OTHER';
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9]{5,20}$/, { message: 'Số giấy tờ chỉ gồm chữ và số, 5 đến 20 ký tự' }) idNumber?: string;
  @IsOptional() @Matches(DATE) dateOfBirth?: string;
  @IsOptional() @IsIn(['MALE', 'FEMALE', 'OTHER']) gender?: 'MALE' | 'FEMALE' | 'OTHER';
}

export class RoomLineInput {
  @IsUUID() roomId: string;
  /** Giá mỗi đêm (VND, đã gồm phí và VAT), dạng chuỗi số nguyên. Bỏ trống = giá gốc hạng phòng. */
  @IsOptional() @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight?: string;
  @IsOptional() @IsInt() @Min(0) @Max(4) extraBeds?: number;
  /** Phụ thu mỗi giường phụ mỗi đêm; bỏ trống = mức của hạng phòng */
  @IsOptional() @Matches(VND, { message: 'extraBedRate phải là số nguyên VND' }) extraBedRate?: string;
}

export class CreateReservationDto {
  @IsString() propertyId: string;
  @ValidateNested() @Type(() => GuestInput) guest: GuestInput;
  /** Khách cũ (hồ sơ CRM): dùng hồ sơ này thay vì tạo hồ sơ mới từ `guest` */
  @IsOptional() @IsUUID() guestId?: string;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => RoomLineInput) rooms: RoomLineInput[];
  @IsOptional() @IsString() channel?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() @MaxLength(80) segment?: string;
  @IsOptional() @IsString() @MaxLength(500) specialRequest?: string;
  /** Khách vãng lai: tạo và nhận phòng ngay; ngày đến phải là ngày kinh doanh */
  @IsOptional() @IsBoolean() walkIn?: boolean;
  @IsOptional() @Matches(HHMM, { message: 'eta phải dạng HH:MM' }) eta?: string;
  @IsOptional() @Matches(HHMM, { message: 'etd phải dạng HH:MM' }) etd?: string;
  @IsOptional() @IsString() @MaxLength(20) arrivalFlight?: string;
  @IsOptional() @IsString() @MaxLength(20) departureFlight?: string;
  @IsOptional() @IsBoolean() pickup?: boolean;
  @IsOptional() @IsBoolean() dropoff?: boolean;
  /** Mã giá: phòng không nhập giá tay sẽ lấy giá từng đêm theo mùa của mã giá */
  @IsOptional() @IsUUID() ratePlanId?: string;
  /** Ăn sáng / bữa ăn kèm: bỏ trống thì theo mã giá (không có mã giá = chỉ phòng) */
  @IsOptional() @IsIn(Object.values(MealPlan)) mealPlan?: MealPlan;
  /** Không cho ghi nợ vào phòng */
  @IsOptional() @IsBoolean() noPost?: boolean;
  /** OTA thu tiền phòng (Expedia Collect, Agoda prepaid…) */
  @IsOptional() @IsBoolean() otaCollect?: boolean;
  /** Nội bộ / Khách mời: giá 0, không tính phòng bán; bắt buộc với phòng loại Nội bộ. Cần quyền FO.RES.HOUSE_USE và lý do. */
  @IsOptional() @IsBoolean() houseUse?: boolean;
  @IsOptional() @IsString() @MaxLength(300) houseUseReason?: string;
  /** Phase 41: chủ sở hữu tự ở theo hợp đồng (bắt buộc houseUse) */
  @IsOptional() @IsUUID() ownerContractId?: string;
  /** Lý do duyệt giá thấp hơn giá sàn của hạng phòng (quản lý, FO.RES.RATE.FLOOR) */
  @IsOptional() @IsString() @MaxLength(300) rateFloorReason?: string;
  /** Lý do nhận đặt phòng vi phạm giới hạn bán (quản lý, FO.RES.RESTRICTION; Phase 37) */
  @IsOptional() @IsString() @MaxLength(300) restrictionOverrideReason?: string;
  /** Phase 117: kênh đang đóng vì công suất cao mà OTA đã bán trước khi đóng: ghi lý do để nhận (đánh dấu lọt kênh) */
  @IsOptional() @IsString() @MaxLength(300) channelClosureReason?: string;
  /** Mã khuyến mãi (Phase 33): áp vào giá từng đêm theo mã giá / giá gốc; không dùng cùng giá nhập tay */
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsString({ each: true }) @Matches(/^[A-Za-z0-9_-]{2,20}$/, { each: true, message: 'Mã khuyến mãi: chữ, số, - _ (2–20 ký tự)' }) promoCodes?: string[];
  /** Đặt phòng bằng ngoại tệ (Phase 34): tiền tệ, số tiền gốc, tỷ giá OTA (bỏ trống = tỷ giá ngày) */
  @IsOptional() @IsIn(SOURCE_CURRENCIES) sourceCurrency?: string;
  @IsOptional() @Matches(FX_AMOUNT, { message: 'Số tiền gốc tối đa 2 số lẻ' }) sourceAmount?: string;
  @IsOptional() @Matches(FX_RATE, { message: 'Tỷ giá tối đa 4 số lẻ' }) sourceExchangeRate?: string;
  /** Phase 71: nguồn tiếp thị (utm_source / utm_medium / utm_campaign) và mã giới thiệu; giá trị không hợp lệ bị bỏ qua */
  @IsOptional() @IsString() @MaxLength(100) utmSource?: string;
  @IsOptional() @IsString() @MaxLength(100) utmMedium?: string;
  @IsOptional() @IsString() @MaxLength(100) utmCampaign?: string;
  @IsOptional() @IsString() @MaxLength(100) referralCode?: string;
  /** Chờ xác nhận (TENTATIVE): giữ phòng đến hạn giữ chỗ; xác nhận tay hoặc nhận cọc thì thành CONFIRMED, quá hạn thì tự nhả */
  @IsOptional() @IsBoolean() tentative?: boolean;
  /** Hạn giữ chỗ (ISO, có giờ). Bỏ trống = bây giờ + TENTATIVE_OPTION_HOURS (mặc định 24 giờ), không muộn hơn 18:00 ngày đến */
  @IsOptional() @IsISO8601({ strict: true }) optionUntil?: string;
  /** Lý do chờ: chờ cọc, chờ khách chốt, chờ đại lý xác nhận… */
  @IsOptional() @IsString() @MaxLength(200) tentativeReason?: string;
}

export class ConfirmTentativeDto {
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class TentativeOptionDto {
  @IsISO8601({ strict: true }) optionUntil: string;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class CancelReservationDto {
  @IsString() @MinLength(3) reason: string;
  /** Phí huỷ thu vào folio (VND). Bỏ trống = không thu; thấp hơn chính sách cần quyền FO.FEE.WAIVE */
  @IsOptional() @Matches(/^\d{1,12}$/, { message: 'Phí phải là số nguyên VND' }) feeAmount?: string;
  /** Phase 65: miễn / giảm phí theo sự kiện bất khả kháng đang hiệu lực (quyền FO.FM.ACTION) */
  @IsOptional() @IsUUID() forceMajeureEventId?: string;
}

export class GuestPatch {
  @IsOptional() @IsString() @MinLength(2) fullName?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() nationality?: string;
}

/** Sửa thông tin đặt phòng (không đổi ngày, không đổi phòng: dùng move-room, change-dates) */
export class UpdateReservationDto {
  @IsOptional() @IsIn(Object.values(MealPlan)) mealPlan?: MealPlan;
  @IsOptional() @ValidateNested() @Type(() => GuestPatch) guest?: GuestPatch;
  @IsOptional() @IsInt() @Min(1) @Max(20) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsOptional() @IsString() @MaxLength(500) specialRequest?: string;
  @IsOptional() @IsString() @MaxLength(80) channel?: string;
  @IsOptional() @IsBoolean() noPost?: boolean;
  @IsOptional() @IsBoolean() otaCollect?: boolean;
  /** Hạn mức ghi nợ vào phòng (F&B, spa); chuỗi rỗng hoặc null = bỏ hạn mức */
  @IsOptional() @ValidateIf((_, v) => v !== null && v !== '') @Matches(/^\d{1,15}$/, { message: 'roomChargeLimit phải là số nguyên VND' }) roomChargeLimit?: string | null;
  @IsOptional() @IsString() @MaxLength(80) segment?: string;
  @IsOptional() @IsString() @MaxLength(80) agentRef?: string;
  @IsOptional() @Matches(HHMM, { message: 'eta phải dạng HH:MM' }) eta?: string;
  @IsOptional() @Matches(HHMM, { message: 'etd phải dạng HH:MM' }) etd?: string;
  @IsOptional() @IsString() @MaxLength(20) arrivalFlight?: string;
  @IsOptional() @IsString() @MaxLength(20) departureFlight?: string;
  @IsOptional() @IsBoolean() pickup?: boolean;
  @IsOptional() @IsBoolean() dropoff?: boolean;
  /** Phase 121: khách xin nhận phòng sớm, buồng phòng ưu tiên dọn phòng này */
  @IsOptional() @IsBoolean() earlyCheckIn?: boolean;
  /** Tiền tệ gốc (Phase 34); 'VND' = bỏ khai báo ngoại tệ */
  @IsOptional() @IsIn(['VND', ...SOURCE_CURRENCIES]) sourceCurrency?: string;
  @IsOptional() @Matches(FX_AMOUNT, { message: 'Số tiền gốc tối đa 2 số lẻ' }) sourceAmount?: string;
  @IsOptional() @Matches(FX_RATE, { message: 'Tỷ giá tối đa 4 số lẻ' }) sourceExchangeRate?: string;
}

export class MoveRoomDto {
  @IsUUID() reservationRoomId: string;
  @IsUUID() roomId: string;
  /** Giá mới mỗi đêm cho các đêm còn lại; bỏ trống = giữ giá cũ */
  @IsOptional() @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight?: string;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
  /** Khách đang ở chuyển sang phòng chưa sạch: bắt buộc lý do, quyền FO.CHECKIN.DIRTY (như nhận phòng chưa sạch) */
  @IsOptional() @IsString() @MaxLength(200) dirtyReason?: string;
}

export class ChangeDatesDto {
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
}

export class SetRateDto {
  @IsUUID() reservationRoomId: string;
  @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight: string;
  /** Đổi giá thủ công là thao tác nhạy cảm (mức 2): bắt buộc lý do, lưu nhật ký */
  @IsString() @MinLength(3, { message: 'Ghi lý do đổi giá (ít nhất 3 ký tự)' }) @MaxLength(300) reason: string;
}

export const RES_STATUSES = ['WAITLIST', 'TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW'] as const;

export class ListReservationsQuery {
  @IsOptional() @IsString() q?: string;
  /** Nhiều trạng thái ngăn bởi dấu phẩy */
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsIn(['arrival', 'departure', 'stay', 'created']) dateField?: 'arrival' | 'departure' | 'stay' | 'created';
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
  @IsOptional() @IsString() channel?: string;
  @IsOptional() @IsString() segment?: string;
  @IsOptional() @IsUUID() agentId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) size?: number;
}

/** Phiếu đăng ký theo đoàn: cả sự kiện / đoàn, hoặc các đặt phòng được chọn */
export class GroupRegistrationQuery {
  @ValidateIf((o: GroupRegistrationQuery) => !o.ids || o.eventId !== undefined) @IsUUID() eventId?: string;
  /** Các mã đặt phòng (uuid) ngăn bởi dấu phẩy, tối đa 100 */
  @IsOptional() @IsString() @MaxLength(3700) ids?: string;
}

export class NoShowDto {
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
  @IsOptional() @Matches(/^\d{1,12}$/, { message: 'Phí phải là số nguyên VND' }) feeAmount?: string;
  @IsOptional() @IsUUID() forceMajeureEventId?: string;
}
export class FeeQuery {
  @IsIn(['CANCEL', 'NO_SHOW']) kind: 'CANCEL' | 'NO_SHOW';
}

/** Đưa vào danh sách chờ: chưa giữ phòng, chỉ ghi hạng phòng và số phòng muốn đặt. */
export class WaitlistDto {
  @IsString() propertyId: string;
  @ValidateNested() @Type(() => GuestInput) guest: GuestInput;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
  @IsUUID() roomTypeId: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) rooms?: number;
  @IsOptional() @IsString() channel?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() @MaxLength(80) segment?: string;
  @IsOptional() @IsString() @MaxLength(500) specialRequest?: string;
}

/** Xác nhận đặt phòng từ danh sách chờ. Bỏ trống roomIds = tự chọn phòng trống cùng hạng. */
export class ConfirmWaitlistDto {
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) roomIds?: string[];
  @IsOptional() @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight?: string;
}

export class ExtraBedDto {
  @IsUUID() reservationRoomId: string;
  @IsInt() @Min(0) @Max(4) extraBeds: number;
  @IsOptional() @Matches(VND, { message: 'extraBedRate phải là số nguyên VND' }) extraBedRate?: string;
}

/** Nhân bản đặt phòng sang ngày khác: cùng khách, cùng hạng phòng, giá, nguồn. */
export class CopyReservationDto {
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
}

/** Khách ở chung phòng (share room), có folio riêng nếu cần. */
export class AddSharerDto {
  @IsString() @MinLength(2) @MaxLength(120) fullName: string;
  @IsOptional() @IsString() @MaxLength(2) nationality?: string;
  @IsOptional() @IsUUID() roomId?: string;
  @IsOptional() @IsBoolean() ownFolio?: boolean;
}

/** Rà giao diện 13/12: huỷ trả phòng ghi lý do vào nhật ký (màn hình bắt buộc; nút Hoàn tác trên thông báo gửi lý do mặc định) */
export class UndoCheckOutDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class CheckInDto {
  /** Phòng chưa sạch mà vẫn cho khách vào (khách VIP đến sớm…): bắt buộc lý do, quyền FO.CHECKIN.DIRTY */
  @IsOptional() @IsString() @MaxLength(300) dirtyReason?: string;
  /** Rà giao diện 13/12: CHECKIN_ID_GUARD=on mà còn người thiếu số giấy tờ: quản lý ca (FO.CHECKIN.DIRTY) ghi lý do để cho nhận */
  @IsOptional() @IsString() @MaxLength(300) idReason?: string;
}

/** Giới hạn bán vượt cho một hạng phòng trong khoảng ngày [from, to) */
export class OverbookLimitDto {
  @IsUUID() roomTypeId: string;
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsInt() @Min(0) @Max(50) limit: number;
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
}

/** Nhận đặt phòng bán vượt: theo hạng phòng, chưa xếp số phòng */
export class OverbookDto extends WaitlistDto {
  @IsOptional() @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight?: string;
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
  @IsOptional() @IsString() @MaxLength(300) channelClosureReason?: string;
}

/** Chuyển khách (walk) vì hết phòng thật: ghi nơi nhận, lý do, chi phí đền bù khách sạn chịu */
export class WalkDto {
  @IsOptional() @IsString() destinationPropertyId?: string;
  @IsString() @MinLength(2) @MaxLength(200) destination: string;
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
  @IsOptional() @Matches(/^\d{1,15}$/, { message: 'compensation phải là số nguyên VND' }) compensation?: string;
  /** Phase 118: bỏ qua cơ sở chị em xếp trước còn phòng thì ghi lý do (khách yêu cầu, hạng không tương đương…) */
  @IsOptional() @IsString() @MaxLength(300) skipReason?: string;
}

/** Phase 118: cụm địa lý và thứ tự cơ sở chị em nhận khách */
export class WalkPlanSister {
  @IsString() @MaxLength(40) propertyId: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
export class WalkPlanDto {
  @Matches(/^[A-Z0-9_]{2,30}$/, { message: 'Mã cụm viết hoa, không dấu, vd PHU_QUOC' }) cluster: string;
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => WalkPlanSister) sisters: WalkPlanSister[];
}
/** Phase 118: kết quả gọi xác nhận lại */
export class ReconfirmDto {
  @IsIn(['CONFIRMED', 'NO_RESPONSE']) outcome: 'CONFIRMED' | 'NO_RESPONSE';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

// ---------------------------------------------------------------- Phase 65: bất khả kháng
export const FM_KINDS = ['TYPHOON', 'FLIGHT', 'FERRY', 'OTHER'] as const;
export class DeclareForceMajeureDto {
  @IsIn(FM_KINDS as unknown as string[]) kind: string;
  @IsString() @MinLength(3) @MaxLength(120) title: string;
  @Matches(DATE) startDate: string;
  @Matches(DATE) endDate: string;
  @IsOptional() @Matches(/^\d{1,12}$/, { message: 'Giá hỗ trợ phải là số nguyên VND' }) distressRate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(730) creditDays?: number;
  @IsString() @MinLength(10) @MaxLength(500) reason: string;
}
export class FmDeferDepositDto {
  @IsUUID() reservationId: string;
  @IsString() @MinLength(10) @MaxLength(300) reason: string;
}
export class FmExtendDto {
  @IsUUID() reservationId: string;
  @Matches(DATE) checkOut: string;
  @Matches(/^\d{1,12}$/, { message: 'Giá phải là số nguyên VND' }) rate: string;
  @IsString() @MinLength(10) @MaxLength(300) reason: string;
}
