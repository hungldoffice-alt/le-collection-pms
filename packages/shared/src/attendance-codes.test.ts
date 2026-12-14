import { describe, expect, it } from 'vitest';
import { ATTENDANCE_CODES, attendanceCode, parseAttendanceCell, summarizeCodes } from './attendance-codes';
import { guessOrg, validateOrg } from './org-structure';

describe('Ký hiệu chấm công công ty (15/12)', () => {
  it('đọc ô bảng công: ký hiệu, nửa công, tăng ca, ký hiệu lạ', () => {
    expect(parseAttendanceCell('W')).toEqual({ code: 'W', otHours: 0 });
    expect(parseAttendanceCell(' w/2 ')).toEqual({ code: 'W/2', otHours: 0 });
    expect(parseAttendanceCell('N/2:')).toEqual({ code: 'N/2', otHours: 0 });
    expect(parseAttendanceCell('W+3')).toEqual({ code: 'W', otHours: 3 });
    expect(parseAttendanceCell('NOP')).toEqual({ code: 'NOP', otHours: 0 });
    expect(parseAttendanceCell(null)).toBeNull();
    expect(parseAttendanceCell('  ')).toBeNull();
    expect(parseAttendanceCell('SAT')).toEqual({ error: expect.stringContaining('SAT') });
  });

  it('đếm công như cột tổng của bảng công: W 1, W/2 0,5, NOP 1, OFF và nghỉ 0', () => {
    expect(summarizeCodes(['W', 'W', 'W/2', 'NOP', 'OFF', 'AL', 'UP', null])).toEqual({ workDays: 3.5, by: { W: 2, 'W/2': 1, NOP: 1, OFF: 1, AL: 1, UP: 1 } });
  });

  it('danh mục: mỗi ký hiệu một lần, nghỉ có loại nghỉ, đi làm có mã ca', () => {
    expect(new Set(ATTENDANCE_CODES.map((c) => c.code)).size).toBe(ATTENDANCE_CODES.length);
    for (const c of ATTENDANCE_CODES) {
      if (c.status === 'LEAVE') expect(c.leaveType).toBeTruthy();
      if (c.status === 'PRESENT') expect(c.shift).toBeTruthy();
    }
    expect(attendanceCode('PL')).toMatchObject({ leaveType: 'PAT', paid: false });
    expect(attendanceCode('UP')).toMatchObject({ leaveType: 'UL', paid: false });
  });

  it('đoán khối, cấp, bộ phận từ chức vụ và đơn vị', () => {
    expect(guessOrg('Giám đốc điều hành', 'CÔNG TY')).toEqual({ unit: 'HQ', level: 'EXECUTIVE', department: 'HQ_BOD' });
    expect(guessOrg('Trưởng phòng Kinh doanh', 'CÔNG TY')).toEqual({ unit: 'HQ', level: 'HEAD', department: 'HQ_SM' });
    expect(guessOrg('Quản lý Le Garden Resort', 'LE GARDEN')).toEqual({ unit: 'PROPERTY', level: 'MANAGER', department: 'MGMT' });
    expect(guessOrg('Quản lý Lễ Tân Le Garden', 'LE GARDEN')).toEqual({ unit: 'PROPERTY', level: 'HEAD', department: 'FO' });
    expect(guessOrg('NV bếp & tạp vụ', 'LE BOUTIQUE HOTEL')).toEqual({ unit: 'PROPERTY', level: 'STAFF', department: 'KITCHEN' });
    expect(guessOrg('Thời vụ ca tối', 'CÔNG NHẬT')).toBeNull();
    expect(guessOrg('', 'CÔNG TY')).toBeNull();
    for (const [p, u] of [['Giám đốc điều hành', 'CÔNG TY'], ['Quản lý Le Harmony Spa', 'X'], ['Quản lý buồng phòng', 'X'], ['Nhân viên host', 'X']]) {
      const g = guessOrg(p, u)!;
      expect(validateOrg(g.unit, g.level, g.department)).toBeNull();
    }
  });
});
