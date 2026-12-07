import { expect, it } from 'vitest';
import { addDays, nightsBetween } from './business-date';

it('đếm đêm, qua tháng và năm nhuận', () => {
  expect(nightsBetween('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29']);
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
});
it('từ chối ngày đi trước ngày đến', () => {
  expect(() => nightsBetween('2026-12-10', '2026-12-10')).toThrow();
});
