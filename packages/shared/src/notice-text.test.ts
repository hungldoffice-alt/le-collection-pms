import { describe, expect, it } from 'vitest';
import { noticeDay, noticeDetail, noticeFor, noticeMethod, noticeMonth, noticeSpan, noticeTag } from './notice-text';

describe('câu báo thao tác', () => {
  it('ghép mã và tên, ưu tiên dữ liệu máy chủ trả về', () => {
    expect(noticeTag({ code: 'NCC-012', name: 'Công ty ABC' })).toBe(' NCC-012 · Công ty ABC');
    expect(noticeTag(undefined, { name: 'Khăn tắm' })).toBe(' Khăn tắm');
    expect(noticeTag({ id: 'x' }, { requestNo: 'PR-1', title: 'PR-1' })).toBe(' PR-1');
  });
  it('không lộ mã uuid, thiếu dữ liệu thì rỗng', () => {
    expect(noticeTag({ code: '3f2b8c1a-1111-4222-8333-444455556666' })).toBe('');
    expect(noticeTag(null, undefined, 'abc')).toBe('');
    expect(noticeFor(undefined)).toBe('');
    expect(noticeSpan({})).toBe('');
  });
  it('tên dài được rút gọn', () => {
    expect(noticeTag({ name: 'a'.repeat(200) }).length).toBeLessThanOrEqual(81);
  });
  it('ngày, tháng, khoảng ngày theo dd/mm/yyyy', () => {
    expect(noticeDay('2026-12-23')).toBe('23/12/2026');
    expect(noticeMonth('2026-12')).toBe('12/2026');
    expect(noticeMonth('2026-12-01')).toBe('12/2026');
    expect(noticeSpan({ startDate: '2026-12-01', endDate: '2026-12-05' })).toBe(', 01/12/2026 đến 05/12/2026');
    expect(noticeSpan({ from: '2026-12-01', to: '2026-12-01' })).toBe(', 01/12/2026');
  });
  it('phương thức thu bằng tiếng Việt', () => {
    expect(noticeMethod('BANK_TRANSFER')).toBe('chuyển khoản');
    expect(noticeMethod('MOI')).toBe('MOI');
  });
  it('bỏ câu phụ trống', () => {
    expect(noticeDetail('Lý do: ')).toBeUndefined();
    expect(noticeDetail('Ghi chú: undefined')).toBeUndefined();
    expect(noticeDetail('Lý do: khách đổi ý')).toBe('Lý do: khách đổi ý');
  });
});
