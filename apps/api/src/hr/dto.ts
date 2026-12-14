import { ContractType, EmploymentStatus, OrgLevel, OrgUnit } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreateEmployeeDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã nhân viên chỉ gồm chữ in hoa, số, - _' }) code: string;
  @IsString() @MinLength(2) @MaxLength(120) fullName: string;
  @IsString() @MinLength(2) @MaxLength(30) department: string;
  /** Chức danh hiển thị; bỏ trống = chức danh chuẩn theo cấp và bộ phận */
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) position?: string;
  /** 14/12: khối văn phòng điều hành (HQ) hay cơ sở; mặc định cơ sở */
  @IsOptional() @IsEnum(OrgUnit) orgUnit?: OrgUnit;
  /** 14/12: cấp vị trí; mặc định nhân viên */
  @IsOptional() @IsEnum(OrgLevel) orgLevel?: OrgLevel;
  @Matches(/^[A-Z0-9]{1,10}$/) gradeCode: string;
  @Matches(DATE) startDate: string;
  @IsOptional() @Matches(/^[0-9+ ]{8,15}$/, { message: 'Số điện thoại không hợp lệ' }) phone?: string;
  @IsOptional() @IsUUID() userId?: string;
}

export class UpdateEmployeeDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) fullName?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(30) department?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) position?: string;
  @IsOptional() @IsEnum(OrgUnit) orgUnit?: OrgUnit;
  @IsOptional() @IsEnum(OrgLevel) orgLevel?: OrgLevel;
  @IsOptional() @Matches(/^[A-Z0-9]{1,10}$/) gradeCode?: string;
  @IsOptional() @IsEnum(EmploymentStatus) status?: EmploymentStatus;
  @IsOptional() @Matches(DATE) endDate?: string;
  @IsOptional() @Matches(/^[0-9+ ]{8,15}$/) phone?: string;
  /** Phase 66: đã đăng ký BHXH bắt buộc */
  @IsOptional() @IsBoolean() siEnrolled?: boolean;
}

export class HeadcountDto {
  @IsString() @MinLength(2) @MaxLength(30) department: string;
  @IsInt() @Min(0) @Max(999) approved: number;
}

export class CreatePeriodDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month dạng YYYY-MM' }) month: string;
  /** Phần trăm giữ lại trước khi chia (quỹ đền bù hư hỏng, dự phòng…) */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) retainPct?: number;
  /** Phase 138: DAYS = theo ngày công (cũ), HOURS = theo giờ công đã chấm × trọng số bộ phận */
  @IsOptional() @IsIn(['DAYS', 'HOURS']) basis?: 'DAYS' | 'HOURS';
}

export class EntryInputDto {
  @IsUUID() employeeId: string;
  /** Ngày công, bước 0,5 */
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(31) workDays: number;
  /** KPI phần trăm: 100 = đạt chuẩn, tối đa 200 */
  @IsInt() @Min(0) @Max(200) kpiPct: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class UpdateEntriesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => EntryInputDto) entries: EntryInputDto[];
}

// ---------------------------------------------------------------- PR 39: hồ sơ mở rộng, hợp đồng, ca, xếp lịch, chấm công, nghỉ phép

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MONEY = /^\d{1,13}$/;

export class ProfileDto {
  @IsOptional() @IsIn(['M', 'F', 'O']) gender?: 'M' | 'F' | 'O';
  @IsOptional() @Matches(DATE) birthDate?: string;
  @IsOptional() @Matches(/^\d{9,12}$/, { message: 'Số CCCD gồm 9–12 chữ số' }) idNumber?: string;
  @IsOptional() @Matches(DATE) idIssuedOn?: string;
  @IsOptional() @IsString() @MaxLength(250) address?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @Matches(/^\d{10,13}$/, { message: 'Mã số thuế gồm 10–13 chữ số' }) taxCode?: string;
  @IsOptional() @Matches(/^\d{10}$/, { message: 'Mã số BHXH gồm 10 chữ số' }) insuranceNo?: string;
  @IsOptional() @IsString() @MaxLength(100) bankName?: string;
  @IsOptional() @Matches(/^[0-9A-Z]{4,30}$/) bankAccount?: string;
  @IsOptional() @IsInt() @Min(0) @Max(20) dependents?: number;
}

export class AllowanceDto {
  @Matches(/^[A-Z0-9_]{2,20}$/) code: string;
  @IsString() @MinLength(2) @MaxLength(60) name: string;
  @Matches(MONEY) amount: string;
  /** Phụ cấp chịu thuế TNCN (ăn ca trong mức, điện thoại theo quy chế… có thể không chịu thuế) */
  @IsBoolean() taxable: boolean;
  /** 15/12: số tiền là đơn giá mỗi công (vd ăn trưa 30.000 đ/công) */
  @IsOptional() @IsBoolean() perDay?: boolean;
}

export class ContractDto {
  @Matches(/^[A-Z0-9/_.-]{2,30}$/) contractNo: string;
  @IsEnum(ContractType) type: ContractType;
  @Matches(DATE) startDate: string;
  @IsOptional() @Matches(DATE) endDate?: string;
  @Matches(MONEY) baseSalary: string;
  @Matches(MONEY) insuranceSalary: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => AllowanceDto) allowances?: AllowanceDto[];
  @IsOptional() @IsInt() @Min(1) @Max(31) workDaysPerMonth?: number;
  /** 15/12: MONTHLY lương tháng; DAILY công nhật (lương HĐ = đơn giá một công) */
  @IsOptional() @IsIn(['MONTHLY', 'DAILY']) payBasis?: 'MONTHLY' | 'DAILY';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class EndContractDto {
  @Matches(DATE) endDate: string;
}

export class ShiftDto {
  @Matches(/^[A-Z0-9_-]{1,10}$/) code: string;
  @IsString() @MinLength(2) @MaxLength(60) name: string;
  @Matches(TIME) startTime: string;
  @Matches(TIME) endTime: string;
  @IsOptional() @IsInt() @Min(0) @Max(240) breakMinutes?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0.5) @Max(2) workDays?: number;
}
export class UpdateShiftDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) name?: string;
  @IsOptional() @Matches(TIME) startTime?: string;
  @IsOptional() @Matches(TIME) endTime?: string;
  @IsOptional() @IsInt() @Min(0) @Max(240) breakMinutes?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0.5) @Max(2) workDays?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class RosterCellDto {
  @IsUUID() employeeId: string;
  @Matches(DATE) date: string;
  /** null = xoá ô lịch */
  @IsOptional() @IsIn(['SHIFT', 'OFF']) kind?: 'SHIFT' | 'OFF' | null;
  @IsOptional() @IsUUID() shiftId?: string;
}
export class RosterDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => RosterCellDto) cells: RosterCellDto[];
}
export class CopyWeekDto {
  @Matches(DATE) fromWeekStart: string;
  @Matches(DATE) toWeekStart: string;
}

export class AttendanceDto {
  @IsUUID() employeeId: string;
  @Matches(DATE) date: string;
  @IsIn(['PRESENT', 'ABSENT', 'OFF']) status: 'PRESENT' | 'ABSENT' | 'OFF';
  /** 15/12/2026: ký hiệu chấm công (W, W/2, OFF, NOP…): có thì trạng thái, số công lấy theo ký hiệu, không bắt buộc giờ vào/ra */
  @IsOptional() @Matches(/^[A-Z0-9/+]{1,8}$/) code?: string;
  @IsOptional() @Matches(TIME) checkIn?: string;
  @IsOptional() @Matches(TIME) checkOut?: string;
  @IsOptional() @IsInt() @Min(0) @Max(720) otMinutes?: number;
  /** phút làm đêm 22:00–06:00 (phụ cấp làm đêm) */
  @IsOptional() @IsInt() @Min(0) @Max(720) nightMinutes?: number;
  /** cơ sở làm thực tế khi nhân viên được điều động sang cơ sở khác */
  @IsOptional() @IsString() @MaxLength(40) workedPropertyId?: string;
  /** Ghi đè số công (mặc định tính theo ca) */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(2) workDays?: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class ClockDto {
  @IsIn(['IN', 'OUT']) action: 'IN' | 'OUT';
  /** cơ sở chấm công (nhân viên điều động); mặc định theo lịch ca hoặc cơ sở chính */
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
  /** vị trí từ điện thoại, dùng khi cơ sở bật kiểm tra vùng chấm công */
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  /** Phase 70: sai số định vị (m), cờ vị trí giả lập, BSSID Wi-Fi (ứng dụng điện thoại), mã điểm chấm công 6 số */
  @IsOptional() @IsNumber() @Min(0) @Max(100000) accuracy?: number;
  @IsOptional() @IsBoolean() mocked?: boolean;
  @IsOptional() @IsString() @MaxLength(40) bssid?: string;
  @IsOptional() @Matches(/^\d{6}$/, { message: 'Mã điểm chấm công gồm 6 số' }) checkpoint?: string;
}

export class DecideOtDto {
  /** số phút tăng ca được duyệt (0 = không duyệt) */
  @IsInt() @Min(0) @Max(720) otMinutes: number;
  /** số phút làm đêm được duyệt */
  @IsInt() @Min(0) @Max(720) nightMinutes: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class ClockPolicyDto {
  @IsBoolean() enforce: boolean;
  @IsArray() @ArrayMaxSize(20) @Matches(/^(\d{1,3}\.){3}\d{1,3}\/(\d|[12]\d|3[0-2])$/, { each: true, message: 'Dải IP dạng 192.168.1.0/24' }) allowedCidrs: string[];
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number | null;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number | null;
  @IsOptional() @IsInt() @Min(30) @Max(5000) radiusM?: number | null;
  /** Phase 70 */
  @IsOptional() @IsArray() @ArrayMaxSize(30) @Matches(/^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/, { each: true, message: 'BSSID dạng aa:bb:cc:dd:ee:ff' }) allowedBssids?: string[];
  @IsOptional() @IsBoolean() requireCheckpoint?: boolean;
  @IsOptional() @IsInt() @Min(5) @Max(5000) maxAccuracyM?: number | null;
}

export class LeaveRequestDto {
  @IsUUID() employeeId: string;
  @Matches(/^[A-Z]{2,5}$/) typeCode: string;
  @Matches(DATE) fromDate: string;
  @Matches(DATE) toDate: string;
  @IsOptional() @IsBoolean() halfDay?: boolean;
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
}
export class MyLeaveDto {
  @Matches(/^[A-Z]{2,5}$/) typeCode: string;
  @Matches(DATE) fromDate: string;
  @Matches(DATE) toDate: string;
  @IsOptional() @IsBoolean() halfDay?: boolean;
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
}
export class DecideLeaveDto {
  @IsIn(['APPROVE', 'REJECT']) decision: 'APPROVE' | 'REJECT';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class MonthDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month dạng YYYY-MM' }) month: string;
}

export class CompGrantDto {
  @IsUUID() employeeId: string;
  @Matches(DATE) workDate: string;
  @IsIn([0.5, 1]) days: number;
  @IsString() @MinLength(3) @MaxLength(200) reason: string;
  @IsOptional() @Matches(DATE) expiresOn?: string;
}

export const TRAINING_KINDS = ['INTERNAL', 'EXTERNAL', 'CERTIFICATE'] as const;
export const TRAINING_RESULTS = ['PASS', 'FAIL', 'ATTENDED'] as const;

export class TrainingDto {
  @IsUUID() employeeId: string;
  @IsIn(TRAINING_KINDS) kind: (typeof TRAINING_KINDS)[number];
  @IsString() @MinLength(2) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(120) provider?: string;
  @Matches(DATE) startDate: string;
  @IsOptional() @Matches(DATE) endDate?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(2000) hours?: number;
  @IsOptional() @Matches(/^\d{1,12}$/) cost?: string;
  @IsOptional() @IsIn(TRAINING_RESULTS) result?: string;
  @IsOptional() @IsString() @MaxLength(60) certificateNo?: string;
  @IsOptional() @Matches(DATE) expiresOn?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

/** 15/12/2026: ký hiệu chấm công (danh mục dùng chung cả chuỗi) */
export class AttendanceCodeDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(80) nameEn?: string;
  @IsIn(['WORK', 'OFF', 'HOLIDAY', 'LEAVE']) kind: 'WORK' | 'OFF' | 'HOLIDAY' | 'LEAVE';
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(2) workDays: number;
  @IsBoolean() paid: boolean;
  @IsInt() @Min(0) @Max(500) payRatePct: number;
  @IsOptional() @IsBoolean() night?: boolean;
  @IsOptional() @IsString() @MaxLength(10) leaveTypeCode?: string;
  @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/** 15/12/2026: nhập bảng chấm công ký hiệu từ file Excel (multipart: file, dryRun) */
export class ImportAttendanceDto {
  /** mặc định xem trước; 'false' mới ghi */
  @IsOptional() @IsIn(['true', 'false']) dryRun?: string;
}
