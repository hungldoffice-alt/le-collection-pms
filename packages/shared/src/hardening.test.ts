import { describe, expect, it } from 'vitest';
import { allocateInvoiceLines, splitTaxInclusiveAmount } from './money';
import { reconcileVietQRPayment } from './vietqr';
import { MAKER_CHECKER_ACTIONS, PERMISSIONS, POSITION_TEMPLATES, LEAN_POSITION_TEMPLATES, validateMakerChecker, type SensitiveAction } from './permissions';
import { buildJournal } from './journal';

/** Sinh số ngẫu nhiên lặp lại được (LCG) cho kiểm thử thuộc tính */
function rng(seed: number) {
  let s = seed >>> 0;
  return (n: number) => ((s = (s * 1664525 + 1013904223) >>> 0) % n);
}

describe('splitTaxInclusiveAmount: tách Net / SC / VAT bằng bigint', () => {
  it('giá phòng 1.134.000 (SC 5%, VAT 8%) tách tròn đúng', () => {
    expect(splitTaxInclusiveAmount(1_134_000n, 500, 800)).toEqual({ net: 1_000_000n, serviceCharge: 50_000n, vat: 84_000n, gross: 1_134_000n });
  });
  it('lẻ 1 đồng: tổng 1 VND vẫn cân', () => {
    const s = splitTaxInclusiveAmount(1n, 500, 1000);
    expect(s.net + s.serviceCharge + s.vat).toBe(1n);
    expect(s.net >= 0n && s.serviceCharge >= 0n && s.vat >= 0n).toBe(true);
  });
  it('VAT tính trên (Net + SC), sai số làm tròn ≤ 1 đồng', () => {
    const s = splitTaxInclusiveAmount(2_345_679n, 500, 800);
    const expectVat = ((s.net + s.serviceCharge) * 800n) / 10_000n;
    expect(s.vat - expectVat <= 1n && expectVat - s.vat <= 1n).toBe(true);
  });
  it('10.000 số ngẫu nhiên, mọi tỷ lệ: net + SC + VAT === gross tuyệt đối', () => {
    const r = rng(42);
    const rates = [[0, 0], [500, 800], [500, 1000], [0, 800], [1000, 1000], [500, 0]];
    for (let i = 0; i < 10_000; i++) {
      const g = BigInt(r(1_000_000_000)) * (r(5) === 0 ? -1n : 1n);
      const [sc, vat] = rates[r(rates.length)];
      const s = splitTaxInclusiveAmount(g, sc, vat);
      expect(s.net + s.serviceCharge + s.vat).toBe(g);
    }
  });
  it('từ chối tỷ lệ không phải số nguyên phần vạn', () => {
    expect(() => splitTaxInclusiveAmount(100n, 5.5, 800)).toThrow(RangeError);
    expect(() => splitTaxInclusiveAmount(100n, 500, -1)).toThrow(RangeError);
  });
});

describe('allocateInvoiceLines: tổng dòng khớp tổng hoá đơn (NĐ 70/2025)', () => {
  it('ba dòng lẻ cùng thuế suất: không lệch 1-2 đồng như khi tách từng dòng', () => {
    const lines = [333_333n, 333_333n, 333_334n].map((gross) => ({ gross, serviceChargeBp: 500, vatBp: 800 }));
    const a = allocateInvoiceLines(lines);
    const header = splitTaxInclusiveAmount(1_000_000n, 500, 800);
    expect(a.totals).toEqual(header);
    for (const [i, l] of a.lines.entries()) expect(l.net + l.serviceCharge + l.vat).toBe(lines[i].gross);
  });
  it('trộn VAT 8% và 10%, có dòng giảm trừ âm: tổng theo thuế suất khớp tách cả nhóm', () => {
    const lines = [
      { gross: 1_250_000n, serviceChargeBp: 500, vatBp: 800 },
      { gross: 450_001n, serviceChargeBp: 500, vatBp: 1000 },
      { gross: 99_999n, serviceChargeBp: 500, vatBp: 800 },
      { gross: -50_000n, serviceChargeBp: 500, vatBp: 800 },
    ];
    const a = allocateInvoiceLines(lines);
    expect(a.totals.gross).toBe(1_750_000n);
    expect(a.totals.net + a.totals.serviceCharge + a.totals.vat).toBe(a.totals.gross);
    const v10 = a.byVat.find((b) => b.vatBp === 1000)!;
    expect(v10).toMatchObject(splitTaxInclusiveAmount(450_001n, 500, 1000));
    expect(a.lines[3].vat <= 0n && a.lines[3].serviceCharge <= 0n).toBe(true);
  });
  it('thuộc tính: 2.000 hoá đơn ngẫu nhiên, mỗi dòng và tổng đều cân', () => {
    const r = rng(7);
    for (let k = 0; k < 2000; k++) {
      const n = 1 + r(12);
      const lines = Array.from({ length: n }, () => ({ gross: BigInt(1 + r(5_000_000)), serviceChargeBp: r(2) ? 500 : 0, vatBp: [0, 800, 1000][r(3)] }));
      const a = allocateInvoiceLines(lines);
      a.lines.forEach((l, i) => expect(l.net + l.serviceCharge + l.vat).toBe(lines[i].gross));
      expect(a.byVat.reduce((s, b) => s + b.gross, 0n)).toBe(lines.reduce((s, l) => s + l.gross, 0n));
      expect(a.totals.net + a.totals.serviceCharge + a.totals.vat).toBe(a.totals.gross);
    }
  });
  it('hoá đơn rỗng', () => {
    expect(allocateInvoiceLines([]).totals).toEqual({ net: 0n, serviceCharge: 0n, vat: 0n, gross: 0n });
  });
});

describe('reconcileVietQRPayment: đối soát số tiền', () => {
  it('đủ tiền', () => expect(reconcileVietQRPayment(2_000_000n, 2_000_000n)).toEqual({ status: 'MATCHED_FULL', overpaid: 0n, outstanding: 0n }));
  it('chuyển thừa: phần dư ghi có cho khách', () => expect(reconcileVietQRPayment(2_000_100n, 2_000_000n)).toEqual({ status: 'MATCHED_OVERPAID', overpaid: 100n, outstanding: 0n }));
  it('chuyển thiếu 1 đồng: PARTIAL, giữ phần còn thiếu, không coi là đủ', () => {
    const r = reconcileVietQRPayment(1_999_999n, 2_000_000n);
    expect(r.status).toBe('MATCHED_PARTIAL');
    expect(r.outstanding).toBe(1n);
  });
  it('chỉ nhận bigint, không nhận số âm', () => {
    expect(() => reconcileVietQRPayment(100 as unknown as bigint, 100n)).toThrow(TypeError);
    expect(() => reconcileVietQRPayment(-1n, 100n)).toThrow(RangeError);
  });
});

describe('validateMakerChecker: kiểm soát hai người', () => {
  const actions = Object.keys(MAKER_CHECKER_ACTIONS) as SensitiveAction[];
  it('đủ 5 thao tác theo yêu cầu', () => {
    expect(actions.sort()).toEqual(['FOLIO_CHARGE_VOID', 'GL_ENTRY_REVERSE', 'PAYMENT_REFUND', 'PAYROLL_APPROVE', 'RATE_OVERRIDE_EXCEED_THRESHOLD']);
  });
  it.each(actions)('%s: tự duyệt chính mình bị chặn (kể cả khác hoa thường, khoảng trắng)', (a) => {
    expect(validateMakerChecker('u-1', 'u-1', a)).toMatchObject({ ok: false, code: 'SELF_APPROVAL' });
    expect(validateMakerChecker('LeTan.An', ' letan.an ', a)).toMatchObject({ ok: false, code: 'SELF_APPROVAL' });
  });
  it.each(actions)('%s: thiếu người duyệt bị chặn', (a) => {
    expect(validateMakerChecker('u-1', null, a)).toMatchObject({ ok: false, code: 'APPROVER_REQUIRED' });
    expect(validateMakerChecker('u-1', '', a)).toMatchObject({ ok: false, code: 'APPROVER_REQUIRED' });
  });
  it('người khác duyệt thì hợp lệ; kiêm nhiệm không đổi kết quả vì so theo tài khoản', () => {
    expect(validateMakerChecker('u-1', 'u-2', 'PAYROLL_APPROVE')).toEqual({ ok: true });
  });
  it('thao tác lạ hoặc thiếu người làm thì ném lỗi', () => {
    expect(() => validateMakerChecker('u-1', 'u-2', 'X' as SensitiveAction)).toThrow(RangeError);
    expect(() => validateMakerChecker(' ', 'u-2', 'PAYMENT_REFUND')).toThrow(RangeError);
  });
});

describe('Quyền dữ liệu cá nhân', () => {
  const pii = ['FO.GUEST.PII', 'FO.GUEST.EXPORT'];
  it('có trong danh mục, nhạy cảm, bắt buộc ghi nhật ký, không thuộc vai trò lễ tân', () => {
    for (const c of pii) {
      const p = PERMISSIONS.find((x) => x.code === c)!;
      expect(p).toBeDefined();
      expect(p.sensitive && p.requiresAuditLog).toBe(true);
      expect(p.roles).not.toContain('FRONT_OFFICE');
    }
  });
  it('chức danh lễ tân (Smile GSA, bộ gọn LT-DN) không có sẵn', () => {
    for (const t of [...POSITION_TEMPLATES, ...LEAN_POSITION_TEMPLATES].filter((t) => ['GSA', 'LT-DN', 'FOS', 'NA'].includes(t.code))) {
      for (const c of pii) expect(t.perms).not.toContain(c);
    }
  });
});

describe('Định khoản tiền cọc và Night Audit', () => {
  it('nhận cọc trước ngày đến: chỉ Nợ 1121 / Có 131, không có dòng 511x hay 33311', () => {
    const j = buildJournal([], [{ method: 'VIETQR', amount: 3_000_000n }]);
    expect(j).toEqual([expect.objectContaining({ debitAccount: '1121', creditAccount: '131', amount: 3_000_000n })]);
    expect(j.some((x) => x.creditAccount.startsWith('511') || x.creditAccount === '33311' || x.creditAccount === '3388')).toBe(false);
  });
  it('Night Audit một đêm phòng 1.134.000: Nợ 131 / Có 5113, 3388, 33311 đúng số đã tách', () => {
    const s = splitTaxInclusiveAmount(1_134_000n, 500, 800);
    const j = buildJournal([{ usaliDept: 'ROOMS', revenueAccount: '5113', net: s.net, serviceCharge: s.serviceCharge, vat: s.vat }], []);
    expect(j.map((x) => [x.debitAccount, x.creditAccount, x.amount])).toEqual([
      ['131', '5113', 1_000_000n],
      ['131', '3388', 50_000n],
      ['131', '33311', 84_000n],
    ]);
  });
  it('cọc rồi ở: dư 131 sau Night Audit = tiền phòng - tiền cọc', () => {
    const s = splitTaxInclusiveAmount(1_134_000n, 500, 800);
    const j = [...buildJournal([], [{ method: 'CASH', amount: 500_000n }]), ...buildJournal([{ usaliDept: 'ROOMS', revenueAccount: '5113', ...s }], [])];
    const bal = j.reduce((b, x) => b + (x.debitAccount === '131' ? x.amount : 0n) - (x.creditAccount === '131' ? x.amount : 0n), 0n);
    expect(bal).toBe(634_000n);
  });
});
