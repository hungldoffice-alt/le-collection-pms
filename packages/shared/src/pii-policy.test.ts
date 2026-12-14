import { describe, expect, it } from 'vitest';
import { expandPerms, LEAN_POSITION_TEMPLATES, PERM_CODES, POSITION_TEMPLATES } from './permissions';
import { guestIdLevel, PII_SURFACES, piiAccess, piiAccessForRole } from './pii-policy';

const tpl = (code: string) => {
  const t = [...POSITION_TEMPLATES, ...LEAN_POSITION_TEMPLATES].find((x) => x.code === code)!;
  return piiAccess(t.roles, expandPerms(t.perms));
};
const at = (cells: ReturnType<typeof piiAccess>, key: string) => cells.find((c) => c.surface === key)!;

describe('chính sách che dữ liệu cá nhân', () => {
  it('mọi quyền nhắc đến đều có trong danh mục quyền', () => {
    for (const s of PII_SURFACES) for (const c of [s.openPerm, s.revealPerm, s.exportPerm]) if (c) expect(PERM_CODES.has(c)).toBe(true);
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

  it('kế toán: bằng chứng tranh chấp thẻ vẫn che, hồ sơ nhân viên thấy đủ', () => {
    const ac = piiAccessForRole('ACCOUNTANT');
    expect(at(ac, 'chargeback').view).toBe('MASKED');
    expect(at(ac, 'guest-profile').view).toBe('NONE');
    expect(at(ac, 'employee').view).toBe('FULL');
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
