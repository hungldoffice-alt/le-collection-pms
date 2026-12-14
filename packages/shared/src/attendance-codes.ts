/**
 * Ký hiệu chấm công của Le Collection (15/12/2026, theo chú thích sheet "Chấm công" của bảng lương công ty).
 * Mỗi ô của bảng công là một ký hiệu; PMS lưu ký hiệu vào attendance.code và suy ra trạng thái, số công.
 *
 * - status: trạng thái chấm công PMS (PRESENT đi làm, OFF nghỉ tuần / lễ, LEAVE nghỉ theo chế độ, ABSENT vắng)
 * - workDays: số công tính lương của ngày đó
 * - leaveType: loại nghỉ (bảng leave_types) khi status = LEAVE
 * - paid: ngày nghỉ được công ty trả lương (nghỉ BHXH chi trả, nghỉ không lương = false)
 * - night: làm ca đêm (phụ cấp làm đêm theo Điều 98 BLLĐ 2019)
 * - holiday: làm vào ngày lễ, tết (trả ít nhất 300%, Điều 98)
 * - shift: mã ca trong danh mục Ca làm việc dùng khi xếp lịch
 *
 * Ô có dạng "W+3" là ký hiệu W kèm 3 giờ tăng ca.
 */

export type AttendanceCodeStatus = 'PRESENT' | 'OFF' | 'LEAVE' | 'ABSENT';

export interface AttendanceCode {
  code: string;
  label: string;
  en: string;
  status: AttendanceCodeStatus;
  workDays: number;
  leaveType?: string;
  paid: boolean;
  night?: boolean;
  holiday?: boolean;
  shift?: string;
  group: 'WORK' | 'OFF' | 'LEAVE';
}

export const ATTENDANCE_CODES: readonly AttendanceCode[] = [
  { code: 'W', label: 'Làm việc đủ ngày', en: 'Working day', status: 'PRESENT', workDays: 1, paid: true, shift: 'W', group: 'WORK' },
  { code: 'W/2', label: 'Làm việc nửa ngày', en: 'Half working day', status: 'PRESENT', workDays: 0.5, paid: true, shift: 'W/2', group: 'WORK' },
  { code: 'N', label: 'Làm ca đêm', en: 'Night working day', status: 'PRESENT', workDays: 1, paid: true, night: true, shift: 'N', group: 'WORK' },
  { code: 'N/2', label: 'Làm nửa ca đêm', en: 'Half night working day', status: 'PRESENT', workDays: 0.5, paid: true, night: true, shift: 'N/2', group: 'WORK' },
  { code: 'NO', label: 'Không nghỉ tuần (đi làm ngày nghỉ tuần)', en: 'No off', status: 'PRESENT', workDays: 1, paid: true, shift: 'W', group: 'WORK' },
  { code: 'NOP', label: 'Không nghỉ lễ (đi làm ngày lễ)', en: 'No off public holiday', status: 'PRESENT', workDays: 1, paid: true, holiday: true, shift: 'W', group: 'WORK' },
  { code: 'NOPN', label: 'Không nghỉ lễ, làm ca đêm', en: 'No off public holiday, night', status: 'PRESENT', workDays: 1, paid: true, holiday: true, night: true, shift: 'N', group: 'WORK' },
  { code: 'BT', label: 'Đi công tác', en: 'Business trip', status: 'PRESENT', workDays: 1, paid: true, shift: 'W', group: 'WORK' },
  { code: 'T', label: 'Đào tạo', en: 'Training', status: 'PRESENT', workDays: 1, paid: true, shift: 'W', group: 'WORK' },
  { code: 'OFF', label: 'Nghỉ tuần', en: 'Day off', status: 'OFF', workDays: 0, paid: false, group: 'OFF' },
  { code: 'PH', label: 'Nghỉ lễ, tết (có lương)', en: 'Public holiday', status: 'OFF', workDays: 0, paid: true, group: 'OFF' },
  { code: 'AL', label: 'Nghỉ phép năm', en: 'Annual leave', status: 'LEAVE', workDays: 0, leaveType: 'AL', paid: true, group: 'LEAVE' },
  { code: 'CL', label: 'Nghỉ bù lễ', en: 'Compensation leave', status: 'LEAVE', workDays: 0, leaveType: 'CL', paid: true, group: 'LEAVE' },
  { code: 'LL', label: 'Nghỉ bù không nghỉ tuần', en: 'Leave in lieu', status: 'LEAVE', workDays: 0, leaveType: 'LL', paid: true, group: 'LEAVE' },
  { code: 'SL', label: 'Nghỉ ốm (BHXH chi trả)', en: 'Sick leave', status: 'LEAVE', workDays: 0, leaveType: 'SL', paid: false, group: 'LEAVE' },
  { code: 'WL', label: 'Nghỉ cưới', en: 'Wedding leave', status: 'LEAVE', workDays: 0, leaveType: 'WL', paid: true, group: 'LEAVE' },
  { code: 'FL', label: 'Nghỉ tang', en: 'Funeral leave', status: 'LEAVE', workDays: 0, leaveType: 'FL', paid: true, group: 'LEAVE' },
  { code: 'ML', label: 'Nghỉ thai sản (BHXH chi trả)', en: 'Maternity leave', status: 'LEAVE', workDays: 0, leaveType: 'ML', paid: false, group: 'LEAVE' },
  { code: 'PL', label: 'Nghỉ khi vợ sinh con (BHXH chi trả)', en: 'Paternity leave', status: 'LEAVE', workDays: 0, leaveType: 'PAT', paid: false, group: 'LEAVE' },
  { code: 'UP', label: 'Nghỉ không lương', en: 'Unpaid leave', status: 'LEAVE', workDays: 0, leaveType: 'UL', paid: false, group: 'LEAVE' },
];

export const ATTENDANCE_CODE_LIST = ATTENDANCE_CODES.map((c) => c.code);

export const attendanceCode = (code: string | null | undefined) => (code ? ATTENDANCE_CODES.find((c) => c.code === code) : undefined);

/**
 * Đọc một ô bảng công: "W", "w/2", "N/2:", "W+3" (3 giờ tăng ca), "NOP".
 * Trả null khi ô trống; { error } khi không phải ký hiệu đã biết.
 */
export function parseAttendanceCell(v: unknown): { code: string; otHours: number } | { error: string } | null {
  if (v === null || v === undefined) return null;
  const raw = String(v).trim().toUpperCase().replace(/\s+/g, '').replace(/:$/, '');
  if (!raw) return null;
  const m = /^([A-Z]+(?:\/2)?)(?:\+(\d+(?:[.,]\d+)?)H?)?$/.exec(raw);
  if (!m || !attendanceCode(m[1])) return { error: `Ký hiệu "${String(v).trim()}" không có trong danh mục` };
  return { code: m[1], otHours: m[2] ? Number(m[2].replace(',', '.')) : 0 };
}

/** Đếm theo nhóm như cột tổng của bảng công công ty: tổng công, OFF, AL, CL, LL, PH, UP, NO, NOP */
export function summarizeCodes(codes: readonly (string | null | undefined)[]) {
  const by: Record<string, number> = {};
  let workDays = 0;
  for (const c of codes) {
    const a = attendanceCode(c);
    if (!a) continue;
    by[a.code] = (by[a.code] ?? 0) + 1;
    workDays += a.workDays;
  }
  return { workDays, by };
}
