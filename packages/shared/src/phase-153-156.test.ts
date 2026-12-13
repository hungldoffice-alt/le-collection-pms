import { describe, expect, it } from 'vitest';
import { attritionCalc, attritionSchedule, dueMilestones, guaranteedAmount, guaranteedNights, parseMilestoneDays, weightedBlockRate } from './group-attrition';
import { b2bLineCheck, parseHhmm, slaMinutesLeft, valetDueAt, valetNeedsPhoto, valetTag } from './laundry-streams';
import { creditLimitChangeCheck, econtractEffective, econtractInForce, econtractNext, pdfIsIncrementalOf, pdfLatestSigningTime, pdfSignatureCount } from './e-contract';
import { daysInMonth, daysRatio, monthsBack, wcFlags, wcMonth } from './working-capital';

describe('Phase 153: hụt phòng đoàn', () => {
  it('bảo đảm tối thiểu làm tròn lên', () => {
    expect(guaranteedNights(100, 2000)).toBe(80);
    expect(guaranteedNights(33, 1000)).toBe(30); // 29.7 → 30
    expect(guaranteedAmount(10_000_001n, 1000)).toBe(9_000_001n);
  });
  it('phạt hụt phòng và ăn uống trừ phần đã ghi', () => {
    const t = { contractedRoomNights: 100, allowableBp: 2000, minCatering: 50_000_000n, cateringAllowableBp: 1000, penaltyRate: 1_200_000n };
    const a = attritionCalc(t, { pickedRoomNights: 70, cateringActual: 40_000_000n, roomCharged: 0n, cateringCharged: 0n });
    expect(a.guaranteedRoomNights).toBe(80);
    expect(a.shortfallRoomNights).toBe(10);
    expect(a.roomPenaltyTotal).toBe(12_000_000n);
    expect(a.roomDelta).toBe(12_000_000n);
    expect(a.cateringGuaranteed).toBe(45_000_000n);
    expect(a.cateringDelta).toBe(5_000_000n);
    // mốc sau: đoàn giảm thêm 5 đêm, đã ghi 12 triệu → chỉ ghi phần chênh 6 triệu; ăn uống đã ghi đủ
    const b = attritionCalc(t, { pickedRoomNights: 65, cateringActual: 40_000_000n, roomCharged: 12_000_000n, cateringCharged: 5_000_000n });
    expect(b.roomDelta).toBe(6_000_000n);
    expect(b.cateringDelta).toBe(0n);
    // đoàn đặt thêm: không hoàn tự động (delta không âm)
    expect(attritionCalc(t, { pickedRoomNights: 90, cateringActual: 0n, roomCharged: 12_000_000n, cateringCharged: 0n }).roomDelta).toBe(0n);
  });
  it('giá phạt mặc định = giá khối phòng bình quân', () => {
    expect(weightedBlockRate([{ rooms: 10, rate: 1_000_000n }, { rooms: 30, rate: 2_000_000n }])).toBe(1_750_000n);
    expect(weightedBlockRate([])).toBe(0n);
  });
  it('lịch mốc T-30 / T-14 / T-7 và hạn nhả khối phòng', () => {
    const s = attritionSchedule('2027-03-31', [7, 30, 14], '2027-03-17');
    expect(s.map((m) => m.code)).toEqual(['T30', 'T14', 'T7']); // hạn nhả trùng T-14
    const s2 = attritionSchedule('2027-03-31', [30, 14, 7], '2027-03-20');
    expect(s2.map((m) => m.code)).toEqual(['T30', 'T14', 'CUTOFF', 'T7']);
    expect(dueMilestones(s2, '2027-03-18', ['T30'], '2027-03-31').map((m) => m.code)).toEqual(['T14']);
    expect(dueMilestones(s2, '2027-04-01', [], '2027-03-31')).toEqual([]);
    expect(parseMilestoneDays('7, 30,14 x 400')).toEqual([30, 14, 7]);
    expect(parseMilestoneDays('')).toEqual([30, 14, 7]);
  });
});

describe('Phase 154: xưởng giặt 3 luồng', () => {
  const sla = { cutoff: '10:00', dueTime: '18:00', expressHours: 4 };
  it('hạn trả trong ngày nếu nhận trước giờ chốt (giờ Việt Nam)', () => {
    expect(valetDueAt(new Date('2027-01-05T02:30:00Z'), false, sla).toISOString()).toBe('2027-01-05T11:00:00.000Z'); // 09:30 → 18:00
    expect(valetDueAt(new Date('2027-01-05T04:00:00Z'), false, sla).toISOString()).toBe('2027-01-06T11:00:00.000Z'); // 11:00 → hôm sau
    expect(valetDueAt(new Date('2027-01-05T18:00:00Z'), false, sla).toISOString()).toBe('2027-01-06T11:00:00.000Z'); // 01:00 ngày 6 giờ VN, trước giờ chốt → 18:00 ngày 6
  });
  it('giặt nhanh, phút còn lại, thẻ món', () => {
    expect(valetDueAt(new Date('2027-01-05T04:00:00Z'), true, sla).toISOString()).toBe('2027-01-05T08:00:00.000Z');
    expect(slaMinutesLeft(new Date('2027-01-05T11:00:00Z'), new Date('2027-01-05T11:30:00Z'))).toBe(-30);
    expect(valetTag('VL2701-0007', 3)).toBe('VL2701-0007-03');
    expect(parseHhmm('25:00', '10:00')).toBe('10:00');
    expect(valetNeedsPhoto('GOOD')).toBe(false);
    expect(valetNeedsPhoto('STAIN')).toBe(true);
  });
  it('đối chiếu giao khách sỉ', () => {
    expect(b2bLineCheck({ receivedQty: 100, deliveredQty: 95, damagedQty: 3 })).toEqual({ shortQty: 2, error: null });
    expect(b2bLineCheck({ receivedQty: 10, deliveredQty: 9, damagedQty: 2 }).error).toBeTruthy();
  });
});

const enc = (s: string) => new TextEncoder().encode(s);
const sig = (m: string) => `<< /Type /Sig /ByteRange [0 100 200 300] /Contents <00> /M (D:${m}) >>`;

describe('Phase 155: hợp đồng điện tử', () => {
  it('chuyển trạng thái đúng vòng đời', () => {
    expect(econtractNext('DRAFT', 'SEND')).toBe('PENDING_COUNTERPARTY_SIGN');
    expect(econtractNext('PENDING_COUNTERPARTY_SIGN', 'COUNTERPARTY_SIGNED')).toBe('PENDING_INTERNAL_CA_SIGN');
    expect(econtractNext('PENDING_INTERNAL_CA_SIGN', 'INTERNAL_SIGNED')).toBe('FULLY_SIGNED');
    expect(econtractNext('FULLY_SIGNED', 'EXPIRE')).toBe('EXPIRED');
    expect(econtractNext('FULLY_SIGNED', 'VOID')).toBeNull();
    expect(econtractNext('DRAFT', 'INTERNAL_SIGNED')).toBeNull();
  });
  it('đếm chữ ký, giờ ký, bản ký tiếp', () => {
    const draft = enc('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n');
    const cp = enc(new TextDecoder().decode(draft) + sig("20270110093000+07'00'") + '\n%%EOF\n');
    const full = enc(new TextDecoder().decode(cp) + sig("20270111080000Z") + '\n%%EOF\n');
    expect(pdfSignatureCount(enc('not a pdf'))).toBe(-1);
    expect(pdfSignatureCount(draft)).toBe(0);
    expect(pdfSignatureCount(cp)).toBe(1);
    expect(pdfSignatureCount(full)).toBe(2);
    expect(pdfLatestSigningTime(cp)?.toISOString()).toBe('2027-01-10T02:30:00.000Z');
    expect(pdfLatestSigningTime(full)?.toISOString()).toBe('2027-01-11T08:00:00.000Z');
    expect(pdfIsIncrementalOf(draft, cp)).toBe(true);
    expect(pdfIsIncrementalOf(cp, full)).toBe(true);
    const tampered = full.slice();
    tampered[10] = 0x41;
    expect(pdfIsIncrementalOf(cp, tampered)).toBe(false);
    expect(pdfIsIncrementalOf(cp, cp)).toBe(false);
  });
  it('hiệu lực và kiểm soát hạn mức', () => {
    expect(econtractEffective({ state: 'FULLY_SIGNED', effectiveFrom: '2027-01-01', effectiveTo: '2027-12-31' }, '2027-06-01')).toBe(true);
    expect(econtractEffective({ state: 'FULLY_SIGNED', effectiveFrom: '2027-01-01', effectiveTo: '2027-12-31' }, '2026-12-31')).toBe(false);
    expect(econtractInForce({ state: 'FULLY_SIGNED', effectiveTo: '2027-12-31' }, '2026-12-31')).toBe(true);
    expect(econtractInForce({ state: 'EXPIRED', effectiveTo: '2027-12-31' }, '2027-06-01')).toBe(false);
    expect(creditLimitChangeCheck(100n, 50n, null)).toBe('OK');
    expect(creditLimitChangeCheck(null, 50n, null)).toBe('OK');
    expect(creditLimitChangeCheck(100n, null, 500n)).toBe('UNLIMITED_BLOCKED');
    expect(creditLimitChangeCheck(100n, 200n, null)).toBe('NEEDS_SIGNED');
    expect(creditLimitChangeCheck(100n, 600n, 500n)).toBe('ABOVE_SIGNED');
    expect(creditLimitChangeCheck(100n, 500n, 500n)).toBe('OK');
  });
});

describe('Phase 156: vốn lưu động', () => {
  it('số ngày theo số dư bình quân', () => {
    expect(daysRatio(31_000_000n, 31_000_000n, 31)).toBe(31);
    expect(daysRatio(10n, 0n, 30)).toBeNull();
    expect(daysRatio(-5n, 100n, 30)).toBe(0);
    const m = wcMonth({ month: '2027-01', days: 31, arOpen: 100_000_000n, arClose: 140_000_000n, invOpen: 50_000_000n, invClose: 50_000_000n, apOpen: 60_000_000n, apClose: 40_000_000n, revenue: 310_000_000n, cogs: 62_000_000n, purchases: 100_000_000n });
    expect(m.dso).toBe(12);
    expect(m.dio).toBe(25);
    expect(m.dpo).toBe(15.5);
    expect(m.ccc).toBe(21.5);
  });
  it('cảnh báo vượt ngưỡng và tăng đột biến', () => {
    const base = (dso: number, dio: number, dpo: number) => ({ month: '2026-12', dso, dio, dpo, ccc: dso + dio - dpo, arAvg: 0n, invAvg: 0n, apAvg: 0n, revenue: 1n, cogs: 1n, purchases: 1n });
    const prev = [base(10, 20, 20), base(10, 20, 20), base(10, 20, 20)];
    const f = wcFlags(base(40, 26, 10), prev);
    expect(f.find((x) => x.metric === 'DSO')?.level).toBe('HIGH');
    expect(f.find((x) => x.metric === 'DIO')?.level).toBe('WARN');
    expect(f.find((x) => x.metric === 'DPO')?.level).toBe('WARN');
    expect(f.find((x) => x.metric === 'CCC')?.level).toBe('HIGH');
    expect(wcFlags(base(10, 20, 20), prev)).toEqual([]);
  });
  it('tháng', () => {
    expect(daysInMonth('2028-02')).toBe(29);
    expect(monthsBack('2027-02', 3)).toEqual(['2026-12', '2027-01', '2027-02']);
  });
});
