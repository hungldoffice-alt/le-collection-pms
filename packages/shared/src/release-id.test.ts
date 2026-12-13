import { describe, expect, it } from 'vitest';
import { compareReleaseId, isNewerRelease, isReleaseId } from './release-id';

describe('mã ghi chú Có gì mới', () => {
  it('so theo số thứ tự, không theo chuỗi: bản 33 mới hơn bản 7', () => {
    expect(compareReleaseId('2026-12-12-33', '2026-12-12-7')).toBeGreaterThan(0);
    expect(compareReleaseId('2026-12-12-7', '2026-12-12-33')).toBeLessThan(0);
    expect(compareReleaseId('2026-12-12-10', '2026-12-12-9')).toBeGreaterThan(0);
    expect(compareReleaseId('2026-12-12-9', '2026-12-12-9')).toBe(0);
  });
  it('khác ngày thì ngày sau mới hơn, bất kể số thứ tự', () => {
    expect(compareReleaseId('2026-12-13-1', '2026-12-12-38')).toBeGreaterThan(0);
    expect(compareReleaseId('2026-11-30-40', '2026-12-01-1')).toBeLessThan(0);
  });
  it('chưa xem gì thì mọi bản là mới; mã sai dạng coi là cũ nhất', () => {
    expect(isNewerRelease('2026-12-12-1', null)).toBe(true);
    expect(isNewerRelease('2026-12-12-33', '2026-12-12-9')).toBe(true);
    expect(isNewerRelease('2026-12-12-9', '2026-12-12-33')).toBe(false);
    expect(isNewerRelease('2026-12-12-1', 'rác')).toBe(true);
    expect(isReleaseId('2026-12-12-33')).toBe(true);
    expect(isReleaseId('9999-99-99-99')).toBe(true);
    expect(isReleaseId('abc')).toBe(false);
  });
});
