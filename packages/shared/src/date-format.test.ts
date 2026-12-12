import { describe, expect, it } from 'vitest';
import { dmyText, fmtDate, fmtDateTime, fmtMonth, fmtTime, parseDmy } from './date-format';

describe('định dạng ngày dd/mm/yyyy', () => {
  it('ngày ISO giữ nguyên ngày, có số 0 đầu', () => {
    expect(fmtDate('2026-01-05')).toBe('05/01/2026');
    expect(fmtDate('2026-12-31T00:00:00.000Z')).toBe('31/12/2026'); // cột @db.Date từ Prisma
    expect(fmtDate(null)).toBe('');
  });
  it('thời điểm theo giờ Việt Nam', () => {
    expect(fmtDate('2026-12-31T18:30:00Z')).toBe('01/01/2027');
    expect(fmtDateTime('2026-12-31T18:05:00Z')).toBe('01/01/2027 01:05');
    expect(fmtDateTime(new Date('2026-03-04T02:07:00Z'))).toBe('04/03/2026 09:07');
    expect(fmtTime('2026-03-04T15:00:00Z')).toBe('22:00');
  });
  it('tháng mm/yyyy', () => {
    expect(fmtMonth('2026-03')).toBe('03/2026');
    expect(fmtMonth('2026-03-15')).toBe('03/2026');
  });
  it('đổi ngày trong câu thông báo', () => {
    expect(dmyText('Phiếu hết hạn ngày 2026-02-03, đặt ngày 2026-01-01')).toBe('Phiếu hết hạn ngày 03/02/2026, đặt ngày 01/01/2026');
  });
  it('đọc ngày gõ tay, từ chối ngày không có thật', () => {
    expect(parseDmy('5/1/2026')).toBe('2026-01-05');
    expect(parseDmy('05-01-2026')).toBe('2026-01-05');
    expect(parseDmy('05.01.26')).toBe('2026-01-05');
    expect(parseDmy('05012026')).toBe('2026-01-05');
    expect(parseDmy('29/02/2028')).toBe('2028-02-29');
    expect(parseDmy('31/02/2026')).toBeNull();
    expect(parseDmy('29/02/2026')).toBeNull();
    expect(parseDmy('13/13/2026')).toBeNull();
    expect(parseDmy('2026-01-05')).toBeNull();
    expect(parseDmy('')).toBeNull();
  });
});
