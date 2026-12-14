import { describe, expect, it } from 'vitest';
import { inferLevel, levelLabel, standardTitle, validateOrg } from './org-structure';

describe('cơ cấu tổ chức nhân sự', () => {
  it('cơ sở chỉ có quản lý, phụ trách bộ phận, nhân viên', () => {
    expect(validateOrg('PROPERTY', 'MANAGER', 'MGMT')).toBeNull();
    expect(validateOrg('PROPERTY', 'HEAD', 'FO')).toBeNull();
    expect(validateOrg('PROPERTY', 'STAFF', 'HK')).toBeNull();
    expect(validateOrg('PROPERTY', 'EXECUTIVE', 'MGMT')).toMatch(/không có cấp/);
    expect(validateOrg('PROPERTY', 'MANAGER', 'FO')).toMatch(/Ban quản lý/);
    expect(validateOrg('PROPERTY', 'STAFF', 'MGMT')).toMatch(/chỉ có/);
    expect(validateOrg('PROPERTY', 'STAFF', 'HQ_FIN')).toMatch(/bộ phận của cơ sở/);
  });
  it('văn phòng điều hành dùng phòng ban HQ_*', () => {
    expect(validateOrg('HQ', 'EXECUTIVE', 'HQ_BOD')).toBeNull();
    expect(validateOrg('HQ', 'HEAD', 'HQ_FIN')).toBeNull();
    expect(validateOrg('HQ', 'STAFF', 'FO')).toMatch(/phòng ban/);
    expect(validateOrg('HQ', 'MANAGER', 'HQ_FIN')).toMatch(/không có cấp/);
    expect(validateOrg('HQ', 'EXECUTIVE', 'HQ_FIN')).toMatch(/Ban Tổng giám đốc/);
  });
  it('chức danh chuẩn', () => {
    expect(standardTitle('PROPERTY', 'MANAGER', 'MGMT')).toBe('Quản lý cơ sở');
    expect(standardTitle('PROPERTY', 'HEAD', 'FO')).toBe('Phụ trách lễ tân');
    expect(standardTitle('PROPERTY', 'STAFF', 'HK')).toBe('Nhân viên buồng phòng');
    expect(standardTitle('HQ', 'HEAD', 'HQ_FIN')).toBe('Trưởng phòng Tài chính – Kế toán');
    expect(standardTitle('HQ', 'STAFF', 'HQ_IT')).toBe('Nhân viên Công nghệ thông tin');
    expect(levelLabel('HQ', 'HEAD')).toBe('Trưởng phòng');
    expect(levelLabel('PROPERTY', 'HEAD')).toBe('Phụ trách bộ phận');
  });
  it('đoán cấp từ chức danh cũ', () => {
    expect(inferLevel('Quản lý khách sạn')).toBe('MANAGER');
    expect(inferLevel('GM')).toBe('MANAGER');
    expect(inferLevel('Phó quản lý')).toBe('HEAD');
    expect(inferLevel('Trưởng lễ tân')).toBe('HEAD');
    expect(inferLevel('Bếp trưởng')).toBe('HEAD');
    expect(inferLevel('Giám sát buồng')).toBe('HEAD');
    expect(inferLevel('Lễ tân')).toBe('STAFF');
    expect(inferLevel('Trợ lý quản lý')).toBe('STAFF');
  });
});
