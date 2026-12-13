import { describe, expect, it } from 'vitest';
import {
  BLUEPRINT_GROUPS, BLUEPRINT_GROUP_INFO, BLUEPRINT_ISOLATED, blueprintApplies, blueprintGroupsFor, cloneClockPolicy, propertyShort, remapCode, remapTemplateLines, taxRulesToClone,
} from './blueprint';
import { periodInContract, periodRange, profitShareWaterfall, splitDistributable, validateShares, type ProfitShareTerms } from './profit-share';
import { CONFIRM_RULES, MONEY_REASON_ACTIONS } from './confirm';
import { PERMISSIONS } from './permissions';
import type { IsoDate } from './business-date';

const d = (s: string) => s as IsoDate;

describe('Phase 177: nhân bản cơ sở mới từ cơ sở mẫu', () => {
  it('nhóm theo loại cơ sở: spa không có kinh doanh phòng, nhà hàng', () => {
    expect(blueprintApplies('SALES', 'SPA')).toBe(false);
    expect(blueprintApplies('FNB', 'SPA')).toBe(false);
    expect(blueprintApplies('SPA', 'SPA')).toBe(true);
    expect(blueprintApplies('SALES', 'RESORT')).toBe(true);
    expect(blueprintGroupsFor('SPA', ['SALES', 'FNB', 'SPA', 'HR', 'X'])).toEqual(['SPA', 'HR']);
    expect(blueprintGroupsFor('RESORT', [...BLUEPRINT_GROUPS])).toEqual([...BLUEPRINT_GROUPS]);
    for (const g of BLUEPRINT_GROUPS) expect(BLUEPRINT_GROUP_INFO[g].label.length).toBeGreaterThan(2);
  });

  it('đổi mã duy nhất toàn chuỗi sang cơ sở mới, cắt theo độ dài', () => {
    expect(propertyShort('LE_GARDEN')).toBe('GARDEN');
    expect(remapCode('GARDEN-BAR', 'LE_GARDEN', 'LE_SUNRISE')).toBe('SUNRISE-BAR');
    expect(remapCode('garden_pool', 'LE_GARDEN', 'LE_SUNRISE')).toBe('SUNRISE_POOL');
    expect(remapCode('GARDEN', 'LE_GARDEN', 'LE_SUNRISE')).toBe('SUNRISE');
    expect(remapCode('RENT-01', 'LE_GARDEN', 'LE_SUNRISE')).toBe('SUNRISE-RENT-01');
    expect(remapCode('GARDENIA', 'LE_GARDEN', 'LE_SUNRISE')).toBe('SUNRISE-GARDENIA');
    expect(remapCode('X'.repeat(30), 'LE_GARDEN', 'LE_SUNRISE')).toHaveLength(30);
    expect(remapTemplateLines([{ propertyId: 'LE_GARDEN', a: 1 }, { propertyId: 'LE_LODGE', a: 2 }, { propertyId: null, a: 3 }], 'LE_GARDEN', 'LE_SUNRISE').map((l) => l.propertyId))
      .toEqual(['LE_SUNRISE', 'LE_LODGE', null]);
  });

  it('quy tắc thuế: bản hiệu lực vào ngày mốc áp từ ngày khai trương, bản tương lai giữ ngày, bản đã bị thay hoặc ngừng bỏ', () => {
    const rules = [
      { department: 'ROOM', effectiveFrom: d('2025-01-01'), retired: false, vat: 8 },
      { department: 'ROOM', effectiveFrom: d('2026-07-01'), retired: false, vat: 10 },
      { department: 'ROOM', effectiveFrom: d('2027-03-01'), retired: false, vat: 9 },
      { department: 'ROOM', effectiveFrom: d('2028-01-01'), retired: false, vat: 10 },
      { department: 'FNB', effectiveFrom: d('2026-01-01'), retired: true, vat: 8 },
      { department: 'SPA', effectiveFrom: d('2026-02-01'), retired: false, vat: 10 },
    ];
    // cơ sở mới khai trương cùng thời điểm cơ sở mẫu
    const same = taxRulesToClone(rules, d('2026-12-13'), d('2026-12-13'));
    expect(same.map((r) => [r.department, r.vat, r.cloneFrom])).toEqual([
      ['ROOM', 10, '2026-12-13'], ['ROOM', 9, '2027-03-01'], ['ROOM', 10, '2028-01-01'], ['SPA', 10, '2026-12-13'],
    ]);
    // cơ sở mới khai trương sau quy tắc đã hẹn 01/03/2027: lấy bản 9%, không lấy bản 10% đã bị thay
    const later = taxRulesToClone(rules, d('2026-12-13'), d('2027-06-01'));
    expect(later.map((r) => [r.department, r.vat, r.cloneFrom])).toEqual([
      ['ROOM', 9, '2027-06-01'], ['ROOM', 10, '2028-01-01'], ['SPA', 10, '2027-06-01'],
    ]);
  });

  it('chấm công: tắt chặn, xoá mạng / wifi / toạ độ của cơ sở mẫu', () => {
    const p = cloneClockPolicy({ enforce: true, allowedCidrs: ['10.0.0.0/24'], allowedBssids: ['aa:bb'], lat: 10.2, lng: 103.9, radiusM: 150, graceMin: 5 });
    expect(p).toEqual({ enforce: false, allowedCidrs: [], allowedBssids: [], lat: null, lng: null, radiusM: null, graceMin: 5 });
  });

  it('danh sách sổ sách không chép có đủ sổ cái, folio, kho, công nợ, lương', () => {
    const all = BLUEPRINT_ISOLATED.join(' ');
    for (const k of ['Sổ cái', 'folio', 'tồn kho', 'Công nợ', 'bảng lương']) expect(all).toContain(k);
    expect(CONFIRM_RULES['sys.property_blueprint']?.level).toBe(1);
  });
});

const T: ProfitShareTerms = { baseFeeBp: 300, baseFeeOn: 'REVENUE', incentiveFeeBp: 1000, incentiveHurdleBp: 2000, ffeReserveBp: 300, lossCarryForward: true };

describe('Phase 178: thác chia lợi nhuận BCC / liên doanh', () => {
  it('kỳ lãi đạt ngưỡng: GOP → phí cơ bản → phí khuyến khích → FF&E → chia', () => {
    const w = profitShareWaterfall({ revenue: 1_000_000_000n, operatingCost: 600_000_000n, lossIn: 0n }, T);
    expect(w.gop).toBe(400_000_000n);
    expect(w.gopMarginBp).toBe(4000);
    expect(w.baseFee).toBe(30_000_000n);
    expect(w.incentiveEligible).toBe(true);
    expect(w.incentiveFee).toBe(37_000_000n);
    expect(w.ffeReserve).toBe(30_000_000n);
    expect(w.ndp).toBe(303_000_000n);
    expect(w.distributable).toBe(303_000_000n);
    expect(w.steps.map((s) => s.key)).toEqual(['revenue', 'operatingCost', 'gop', 'baseFee', 'incentiveFee', 'ffeReserve', 'ndp', 'lossUsed', 'distributable']);
    expect(w.steps.slice(0, 7).filter((s) => s.key !== 'gop' && s.key !== 'ndp').reduce((a, s) => a + s.amount, 0n)).toBe(w.ndp);
  });

  it('chưa đạt ngưỡng biên GOP thì không có phí khuyến khích; phí cơ bản theo GOP không âm', () => {
    const w = profitShareWaterfall({ revenue: 1_000_000_000n, operatingCost: 850_000_000n, lossIn: 0n }, T);
    expect(w.gopMarginBp).toBe(1500);
    expect(w.incentiveFee).toBe(0n);
    expect(w.incentiveEligible).toBe(false);
    const g = profitShareWaterfall({ revenue: 100_000_000n, operatingCost: 150_000_000n, lossIn: 0n }, { ...T, baseFeeOn: 'GOP' });
    expect(g.baseFee).toBe(0n);
    expect(profitShareWaterfall({ revenue: 0n, operatingCost: 0n, lossIn: 0n }, T).gopMarginBp).toBeNull();
  });

  it('bù lỗ: kỳ lỗ cộng dồn, kỳ lãi trừ lỗ trước khi chia; không bù lỗ thì ghi thiếu hụt', () => {
    const loss = profitShareWaterfall({ revenue: 200_000_000n, operatingCost: 300_000_000n, lossIn: 0n }, T);
    expect(loss.ndp).toBe(-112_000_000n);
    expect(loss.lossOut).toBe(112_000_000n);
    expect(loss.distributable).toBe(0n);
    const back = profitShareWaterfall({ revenue: 1_000_000_000n, operatingCost: 600_000_000n, lossIn: loss.lossOut }, T);
    expect(back.lossUsed).toBe(112_000_000n);
    expect(back.lossOut).toBe(0n);
    expect(back.distributable).toBe(191_000_000n);
    const partial = profitShareWaterfall({ revenue: 1_000_000_000n, operatingCost: 600_000_000n, lossIn: 500_000_000n }, T);
    expect([partial.lossUsed, partial.lossOut, partial.distributable]).toEqual([303_000_000n, 197_000_000n, 0n]);
    const noCarry = profitShareWaterfall({ revenue: 200_000_000n, operatingCost: 300_000_000n, lossIn: 50_000_000n }, { ...T, lossCarryForward: false });
    expect([noCarry.lossIn, noCarry.shortfall, noCarry.distributable]).toEqual([0n, 112_000_000n, 0n]);
    expect(noCarry.steps.some((s) => s.key === 'lossUsed')).toBe(false);
  });

  it('điều khoản ngoài 0–100% bị từ chối', () => {
    expect(() => profitShareWaterfall({ revenue: 1n, operatingCost: 0n, lossIn: 0n }, { ...T, baseFeeBp: 10001 })).toThrow(RangeError);
    expect(() => profitShareWaterfall({ revenue: 1n, operatingCost: 0n, lossIn: 0n }, { ...T, ffeReserveBp: 1.5 })).toThrow(RangeError);
  });

  it('tỉ lệ các bên cộng đúng 100%, chia khớp từng đồng', () => {
    expect(validateShares([{ key: 'A', shareBp: 10000 }])).toMatch(/2 bên/);
    expect(validateShares([{ key: 'A', shareBp: 3000 }, { key: 'A', shareBp: 7000 }])).toMatch(/trùng/);
    expect(validateShares([{ key: 'A', shareBp: 3000 }, { key: 'B', shareBp: 6000 }])).toMatch(/90%/);
    expect(validateShares([{ key: 'A', shareBp: 0 }, { key: 'B', shareBp: 10000 }])).toMatch(/lớn hơn 0/);
    expect(validateShares([{ key: 'A', shareBp: 3000 }, { key: 'B', shareBp: 7000 }])).toBeNull();
    const parts = splitDistributable(100n, [{ key: 'A', shareBp: 3333 }, { key: 'B', shareBp: 3333 }, { key: 'C', shareBp: 3334 }]);
    expect(parts.reduce((a, p) => a + p.amount, 0n)).toBe(100n);
    expect(splitDistributable(303_000_000n, [{ key: 'VH', shareBp: 3000 }, { key: 'GV', shareBp: 7000 }]).map((p) => p.amount)).toEqual([90_900_000n, 212_100_000n]);
    expect(splitDistributable(-5n, [{ key: 'A', shareBp: 5000 }, { key: 'B', shareBp: 5000 }]).map((p) => p.amount)).toEqual([0n, 0n]);
  });

  it('kỳ theo tháng và thời hạn hợp đồng', () => {
    expect(periodRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange('2031-12')).toEqual({ from: '2031-12-01', to: '2031-12-31' });
    expect(() => periodRange('2031-13')).toThrow(RangeError);
    expect(periodInContract('2031-01', '2031-01-15', null)).toBe(true);
    expect(periodInContract('2030-12', '2031-01-01', null)).toBe(false);
    expect(periodInContract('2031-06', '2031-01-01', '2031-05-31')).toBe(false);
    expect(periodInContract('2031-05', '2031-01-01', '2031-05-10')).toBe(true);
  });

  it('quyền và hộp xác nhận', () => {
    const p = PERMISSIONS.find((x) => x.code === 'FIN.PROFIT_SHARE.EDIT');
    expect(p?.sensitive).toBe(true);
    expect(PERMISSIONS.some((x) => x.code === 'FIN.PROFIT_SHARE')).toBe(true);
    expect(CONFIRM_RULES['fin.profit_share_void']?.level).toBe(2);
    expect(MONEY_REASON_ACTIONS).toContain('fin.profit_share_void');
    for (const k of ['fin.profit_share_contract', 'fin.profit_share_issue', 'fin.profit_share_end', 'fin.profit_share_void', 'sys.property_blueprint'])
      expect((CONFIRM_RULES[k]?.label ?? '').length).toBeLessThanOrEqual(30);
  });
});
