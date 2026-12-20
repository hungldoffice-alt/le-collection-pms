import { describe, expect, it } from 'vitest';
import { blueprintApplies } from './blueprint';
import { hasOutlets, hasRooms, LEGACY_PROPERTY_CODES, normalizePropertyCode, PROPERTY_CODES } from './property';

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

describe('Mã cơ sở chuẩn LE_* (20/12/2026)', () => {
  it('đổi mã cũ sang mã chuẩn, giữ nguyên mã đúng và mã cơ sở mới', () => {
    expect(normalizePropertyCode('GARDEN')).toBe('LE_GARDEN');
    expect(normalizePropertyCode(' hotel ')).toBe('LE_BOUTIQUE');
    expect(normalizePropertyCode('VILLA')).toBe('LE_JARDIN');
    expect(normalizePropertyCode('caysao')).toBe('LE_LODGE');
    expect(normalizePropertyCode('SPA')).toBe('LE_HARMONY');
    expect(normalizePropertyCode('le_jardin')).toBe('LE_JARDIN');
    expect(normalizePropertyCode('LE_SUNRISE')).toBe('LE_SUNRISE');
    expect(Object.keys(PROPERTY_CODES)).toEqual(['LE_GARDEN', 'LE_BOUTIQUE', 'LE_JARDIN', 'LE_LODGE', 'LE_HARMONY']);
    for (const v of Object.values(LEGACY_PROPERTY_CODES)) expect(PROPERTY_CODES[v]).toBeTruthy();
  });
});
