import { describe, expect, it } from 'vitest';
import { blueprintApplies } from './blueprint';
import { hasOutlets, hasRooms } from './property';

describe('điểm bán F&B theo loại cơ sở', () => {
  it('spa có thể có điểm bán (K Coffee tại Le Harmony) nhưng không có phòng', () => {
    expect(hasOutlets('SPA')).toBe(true);
    expect(hasRooms('SPA')).toBe(false);
  });
  it('thêm spa mới không chép nhà hàng của cơ sở mẫu', () => {
    expect(blueprintApplies('FNB', 'SPA')).toBe(false);
    expect(blueprintApplies('FNB', 'HOTEL')).toBe(true);
    expect(blueprintApplies('FNB', 'RESTAURANT')).toBe(true);
  });
});
