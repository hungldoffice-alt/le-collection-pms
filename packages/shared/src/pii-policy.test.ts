import { describe, expect, it } from 'vitest';
import { expandPerms, LEAN_POSITION_TEMPLATES, PERM_CODES, POSITION_TEMPLATES } from './permissions';
import { guestIdLevel, isMaskedIdNumber, maskIdNumber, PII_SURFACES, piiAccess, piiAccessForRole } from './pii-policy';

const tpl = (code: string) => {
  const t = [...POSITION_TEMPLATES, ...LEAN_POSITION_TEMPLATES].find((x) => x.code === code)!;
  return piiAccess(t.roles, expandPerms(t.perms));
};
const at = (cells: ReturnType<typeof piiAccess>, key: string) => cells.find((c) => c.surface === key)!;

describe('chính sách che dữ liệu cá nhân', () => {
  it('mọi quyền nhắc đến đều có trong danh mục quyền', () => {
    for (const s of PII_SURFACES) for (const c of [s.openPerm, s.fullPerm, s.revealPerm, s.exportPerm]) if (c) expect(PERM_CODES.has(c)).toBe(true);
  });

  it('lễ tân: hồ sơ khách chỉ 4 số cuối, khai báo lưu trú thấy đủ và được xuất file', () => {
    const fo = tpl('GSA');
    expect(at(fo, 'guest-profile').view).toBe('MASKED');
    expect(at(fo, 'residence')).toMatchObject({ view: 'FULL', canExport: true });
    expect(at(fo, 'privacy').view).toBe('NONE');
    expect(at(fo, 'employee').view).toBe('NONE');
  });

  it('vai trò Quản lý gán trực tiếp: bấm xem đủ có lý do, xuất dữ liệu khách', () => {
    const mg = piiAccessForRole('MANAGER');
    expect(at(mg, 'guest-profile').view).toBe('REVEAL');
    expect(at(mg, 'privacy')).toMatchObject({ view: 'MASKED', canExport: true });
    expect(guestIdLevel(mg)).toBe('FULL');
  });

  it('buồng phòng, nhà hàng, chỉ xem, kiểm toán: không mở được màn hình có giấy tờ khách', () => {
    for (const r of ['HOUSEKEEPING', 'FNB', 'VIEWER', 'EXTERNAL_AUDITOR'] as const) expect(guestIdLevel(piiAccessForRole(r))).toBe('NONE');
  });

  it('kế toán, quản lý: hồ sơ nhân viên chỉ 4 số cuối; nhân sự thấy đủ', () => {
    const ac = piiAccessForRole('ACCOUNTANT');
    expect(at(ac, 'chargeback').view).toBe('MASKED');
    expect(at(ac, 'guest-profile').view).toBe('NONE');
    expect(at(ac, 'employee').view).toBe('MASKED');
    expect(at(piiAccessForRole('MANAGER'), 'employee').view).toBe('MASKED');
    expect(at(piiAccessForRole('HR'), 'employee').view).toBe('FULL');
    for (const c of ['NS-HC', 'HRM', 'HR-OFFICER', 'DGM-HR']) expect(at(tpl(c), 'employee').view).toBe('FULL');
    for (const c of ['GD-CHUOI', 'QL-CS', 'KTT', 'KTV-TH', 'PAYROLL']) expect(at(tpl(c), 'employee').view).toBe('MASKED');
  });

  it('khai báo lưu trú: chỉ ai có FO.RESIDENCE thấy đủ, chức danh có vai trò lễ tân nhưng không có quyền thì 4 số cuối', () => {
    expect(at(tpl('KD-DP'), 'residence').view).toBe('MASKED');
    expect(at(piiAccess(['FRONT_OFFICE'], ['FO.RES.EDIT']), 'residence').view).toBe('MASKED');
    expect(at(tpl('LT-DN'), 'residence').view).toBe('FULL');
  });

  it('che số: giữ 4 ký tự cuối, nhận ra chuỗi đã che', () => {
    expect(maskIdNumber('079085001234')).toBe('••••••••1234');
    expect(maskIdNumber(null)).toBeNull();
    expect(isMaskedIdNumber('••••1234')).toBe(true);
    expect(isMaskedIdNumber('079085001234')).toBe(false);
  });

  it('quản trị hệ thống thấy hết', () => {
    const ad = piiAccessForRole('ADMIN');
    expect(at(ad, 'guest-profile').view).toBe('REVEAL');
    expect(ad.every((c) => c.view !== 'NONE')).toBe(true);
  });

  it('chức danh có vai trò nhưng thiếu quyền mở màn hình thì không mở được', () => {
    expect(at(piiAccess(['ACCOUNTANT'], []), 'chargeback').view).toBe('NONE');
  });
});
