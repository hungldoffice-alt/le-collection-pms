import { describe, expect, it } from 'vitest';
import { groupRegistrationLines } from './group-registration';

const g = (fullName: string, nationality: string | null = 'VN') => ({ fullName, nationality });

describe('groupRegistrationLines', () => {
  it('một phòng: khách đứng tên, khách ở cùng, còn lại để trống', () => {
    expect(groupRegistrationLines({ guest: g('An'), sharers: [{ ...g('Bình', 'US'), room: '101' }], pax: 3, rooms: ['101'] })).toEqual([[g('An'), g('Bình', 'US'), null]]);
  });
  it('nhiều phòng: chia đều số khách, phần dư vào phòng đầu', () => {
    expect(groupRegistrationLines({ guest: g('An'), sharers: [], pax: 5, rooms: ['101', '102'] })).toEqual([[g('An'), null, null], [null, null]]);
  });
  it('mỗi phòng ít nhất một dòng dù số khách ít hơn số phòng', () => {
    expect(groupRegistrationLines({ guest: g('An'), sharers: [], pax: 1, rooms: ['101', '102'] }).map((x) => x.length)).toEqual([1, 1]);
  });
  it('khách ở cùng chưa rõ phòng vào chỗ trống đầu tiên; phòng khai dư thì bớt dòng trống phòng khác', () => {
    const r = groupRegistrationLines({ guest: g('An'), sharers: [{ ...g('B'), room: null }, { ...g('C'), room: '101' }], pax: 4, rooms: ['101', '102'] });
    expect(r).toEqual([[g('An'), g('C')], [g('B'), null]]);
    const o = groupRegistrationLines({ guest: g('An'), sharers: [{ ...g('B'), room: '101' }, { ...g('C'), room: '101' }], pax: 4, rooms: ['101', '102'] });
    expect(o).toEqual([[g('An'), g('B'), g('C')], [null]]);
  });
  it('khai nhiều hơn số khách: không bỏ ai', () => {
    expect(groupRegistrationLines({ guest: g('An'), sharers: [{ ...g('B'), room: null }], pax: 1, rooms: ['101'] })).toEqual([[g('An'), g('B')]]);
  });
  it('chưa có phòng nào: không có dòng', () => {
    expect(groupRegistrationLines({ guest: g('An'), sharers: [], pax: 2, rooms: [] })).toEqual([]);
  });
});
