import { describe, expect, it } from 'vitest';
import { BRAND_COLORS, BRAND_PHONE, brandPhone, contrastRatio, isWrongBrandPhone, UNIT_BRANDS, unitBrand } from './brand';

describe('Quy chuẩn thương hiệu 1.0', () => {
  it('tương phản đúng số đã đo trong quy chuẩn', () => {
    expect(contrastRatio(BRAND_COLORS.ivory, BRAND_COLORS.teal)).toBeCloseTo(8.4, 1);
    expect(contrastRatio(BRAND_COLORS.gold, BRAND_COLORS.teal)).toBeCloseTo(4.1, 1);
    expect(contrastRatio('#FFFFFF', BRAND_COLORS.teal)).toBeCloseTo(9.8, 1);
    expect(contrastRatio('#E2BE6A', '#163626')).toBeCloseTo(7.4, 1);
    expect(contrastRatio('#A8442C', '#F7EFE3')).toBeGreaterThanOrEqual(5.1);
  });
  it('màu chữ nhỏ của mọi đơn vị đủ 4,5 : 1 trên nền trắng', () => {
    for (const u of Object.values(UNIT_BRANDS)) expect(contrastRatio(u.text, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });
  it('tên viết đúng quy tắc: "Le" + dấu cách, giữ "&", có địa chỉ Phú Quốc', () => {
    for (const u of Object.values(UNIT_BRANDS)) {
      expect(u.name).toMatch(/^Le [A-Z]/);
      expect(u.name).not.toMatch(/ và | and | \+ /);
      expect(u.address).toMatch(/Đặc khu Phú Quốc, Tỉnh An Giang$/);
    }
    expect(UNIT_BRANDS.LE_LODGE.name).toBe('Le Lodge & Glamping Cây Sao');
    expect(unitBrand('LE_JARDIN')?.short).toBe('Villa Jardin');
    expect(unitBrand('LE_UNKNOWN')).toBeNull();
  });
  it('số điện thoại: một số chung, số cũ in nhầm bị thay', () => {
    expect(isWrongBrandPhone('0972 932 666')).toBe(true);
    expect(isWrongBrandPhone('+84 972-932-666')).toBe(true);
    expect(isWrongBrandPhone(BRAND_PHONE)).toBe(false);
    expect(brandPhone('0972932666')).toBe(BRAND_PHONE);
    expect(brandPhone('')).toBe(BRAND_PHONE);
    expect(brandPhone(null)).toBe(BRAND_PHONE);
    expect(brandPhone(' 0792 932 666 ')).toBe('0792 932 666');
  });
});
