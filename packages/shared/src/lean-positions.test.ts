import { describe, expect, it } from 'vitest';
import { expandPerms, LEAN_POSITION_TEMPLATES, PERM_CODES, POSITION_TEMPLATES } from './permissions';

const byCode = Object.fromEntries(LEAN_POSITION_TEMPLATES.map((t) => [t.code, expandPerms(t.perms)]));

describe('bộ chức danh gọn (kiêm nhiệm)', () => {
  it('10 chức danh, mã không trùng bộ Smile, quyền đều hợp lệ', () => {
    expect(LEAN_POSITION_TEMPLATES).toHaveLength(10);
    const smile = new Set(POSITION_TEMPLATES.map((t) => t.code));
    for (const t of LEAN_POSITION_TEMPLATES) {
      expect(smile.has(t.code)).toBe(false);
      expect(t.code).toMatch(/^[A-Z0-9_-]{2,20}$/);
      for (const p of t.perms.filter((x) => !x.startsWith('@') && !x.startsWith('*:') && !x.startsWith('-'))) expect(PERM_CODES.has(p)).toBe(true);
    }
  });

  it('giữ kiểm soát chéo', () => {
    // người thu tiền không tự huỷ, giảm giá, mở lại bill
    for (const c of ['LT-DN', 'NH-DN', 'SPA-DN']) for (const p of ['CH.VOID', 'CH.REBATE', 'POS.VOID', 'POS.DISCOUNT', 'POS.REOPEN', 'FO.CHECKOUT.UNDO']) expect(byCode[c]).not.toContain(p);
    // kế toán không thu tiền tại quầy
    for (const c of ['KTT', 'KTV-TH']) expect(byCode[c]).not.toContain('CH.PAYMENT');
    // lương: nhân sự lập, kế toán tính, chỉ giám đốc duyệt
    for (const c of ['KTT', 'KTV-TH', 'NS-HC', 'QL-CS']) { expect(byCode[c]).not.toContain('PAY.APPROVE'); expect(byCode[c]).not.toContain('HR.SC.APPROVE'); }
    expect(byCode['GD-CHUOI']).toContain('PAY.APPROVE');
    // kế toán viên không tự duyệt mua hàng, không khoá sổ
    expect(byCode['KTV-TH']).not.toContain('PC.APPROVE');
    expect(byCode['KTV-TH']).not.toContain('GL.PERIOD');
    // chỉ giám đốc mở lại kỳ kế toán đã khoá
    expect(byCode.KTT).not.toContain('GL.PERIOD.REOPEN');
  });
});
