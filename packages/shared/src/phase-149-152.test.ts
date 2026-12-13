import { describe, expect, it } from 'vitest';
import { isLostHighValue, lostDisposalError, lostReleaseError } from './lost-found';
import { voucherBreakageDue, voucherRedeemError } from './gift-voucher';
import { arrivalSoon, expectedArrival, lockClearError, lockFaults, lockHealth } from './lock-telemetry';
import { allocateByWeight, attributePayments, citAnnualCheck, citProvisionalSchedule, citQuartersOfYear, citRateBp, taxFundingAlertDue, vatPeriodsOfYear, vatSchedule } from './tax-provision';

describe('Phase 149: đồ thất lạc', () => {
  it('đồ giá trị cao theo nhóm hoặc ước giá', () => {
    expect(isLostHighValue('JEWELRY', null)).toBe(true);
    expect(isLostHighValue('CLOTHING', 1_999_999n)).toBe(false);
    expect(isLostHighValue('CLOTHING', 2_000_000n)).toBe(true);
    expect(isLostHighValue('OTHER', 600_000n, 500_000n)).toBe(true);
  });
  it('trả đồ giá trị cao phải đối chiếu giấy tờ (4 ký tự cuối) và có ảnh tìm thấy, ảnh biên bản', () => {
    const hv = { highValue: true, photoStages: ['FOUND'] };
    expect(lostReleaseError({ highValue: false, photoStages: [] }, { outcome: 'RETURNED', recipientName: 'An' })).toBeNull();
    expect(lostReleaseError(hv, { outcome: 'RETURNED', recipientName: 'An' })).toMatch(/loại giấy tờ/);
    expect(lostReleaseError(hv, { outcome: 'RETURNED', recipientName: 'An', idType: 'CCCD', idLast4: '079123' })).toMatch(/4 ký tự cuối/);
    expect(lostReleaseError(hv, { outcome: 'RETURNED', recipientName: 'An', idType: 'CCCD', idLast4: '1234' })).toMatch(/biên bản/);
    expect(lostReleaseError({ ...hv, photoStages: ['FOUND', 'RELEASE'] }, { outcome: 'RETURNED', recipientName: 'An', idType: 'PASSPORT', idLast4: 'c9k2' })).toBeNull();
    expect(lostReleaseError({ highValue: true, photoStages: ['RELEASE'] }, { outcome: 'RETURNED', recipientName: 'An', idType: 'CCCD', idLast4: '1234' })).toMatch(/ảnh lúc tìm thấy/);
  });
  it('gửi chuyển phát cần đơn vị, mã vận đơn; đồ giá trị cao cần ảnh biên nhận', () => {
    expect(lostReleaseError({ highValue: false, photoStages: [] }, { outcome: 'SHIPPED', recipientName: 'An', carrier: 'VNPost', trackingNo: '12' })).toMatch(/vận đơn/);
    expect(lostReleaseError({ highValue: false, photoStages: [] }, { outcome: 'SHIPPED', recipientName: 'An', carrier: 'VNPost', trackingNo: 'EB123456789VN' })).toBeNull();
    expect(lostReleaseError({ highValue: true, photoStages: ['FOUND'] }, { outcome: 'SHIPPED', recipientName: 'An', carrier: 'DHL', trackingNo: '1234567890' })).toMatch(/biên nhận/);
  });
  it('thanh lý: đủ ngày giữ; đồ giá trị cao chỉ giao nộp có biên bản', () => {
    expect(lostDisposalError({ highValue: false, foundOn: '2026-09-01' }, 'DONATED', '2026-11-29')).toMatch(/Mới giữ 89 ngày/);
    expect(lostDisposalError({ highValue: false, foundOn: '2026-09-01' }, 'DONATED', '2026-11-30')).toBeNull();
    expect(lostDisposalError({ highValue: false, foundOn: '2026-12-13' }, 'DESTROYED', '2026-12-13')).toMatch(/Mới giữ 0 ngày/);
    expect(lostDisposalError({ highValue: true, foundOn: '2026-01-01' }, 'DONATED', '2026-12-01')).toMatch(/giao nộp/);
    expect(lostDisposalError({ highValue: true, foundOn: '2026-12-01' }, 'HANDED_TO_AUTHORITY', '2026-12-02')).toMatch(/biên bản/);
    expect(lostDisposalError({ highValue: true, foundOn: '2026-12-01' }, 'HANDED_TO_AUTHORITY', '2026-12-02', 90, 'BB-01/CA')).toBeNull();
  });
});

describe('Phase 150: phiếu quà tặng', () => {
  const v = { kind: 'STORED_VALUE', status: 'ACTIVE', balance: 500_000n, faceValue: 500_000n, expiresOn: '2026-12-31', sellingEntity: 'COMPANY', participatingPropertyIds: [] as string[] };
  const at = { amount: 200_000n, propertyId: 'LE_GARDEN', propertyEntity: 'COMPANY', businessDate: '2026-12-13' };
  it('hết hạn ghi nhận khi qua ngày hết hạn', () => {
    expect(voucherBreakageDue('2026-12-13', '2026-12-12')).toBe(false);
    expect(voucherBreakageDue('2026-12-13', '2026-12-13')).toBe(true);
  });
  it('kiểm dùng phiếu: hết hạn, khác pháp nhân, ngoài danh sách cơ sở, vượt số dư, gói dùng một lần', () => {
    expect(voucherRedeemError(v, at)).toBeNull();
    expect(voucherRedeemError({ ...v, status: 'EXPIRED' }, at)?.code).toBe('VOUCHER_EXPIRED');
    expect(voucherRedeemError({ ...v, expiresOn: '2026-12-12' }, at)?.code).toBe('VOUCHER_EXPIRED');
    expect(voucherRedeemError({ ...v, sellingEntity: 'org-2' }, at)?.code).toBe('VOUCHER_CROSS_ENTITY');
    expect(voucherRedeemError({ ...v, participatingPropertyIds: ['LE_BOUTIQUE'] }, at)?.code).toBe('VOUCHER_NOT_PARTICIPATING');
    expect(voucherRedeemError(v, { ...at, amount: 600_000n })?.code).toBe('VOUCHER_BALANCE');
    expect(voucherRedeemError({ ...v, kind: 'SERVICE_PACKAGE' }, at)?.code).toBe('VOUCHER_SINGLE_USE');
    expect(voucherRedeemError({ ...v, kind: 'SERVICE_PACKAGE' }, { ...at, amount: 500_000n })).toBeNull();
    // hoàn lại (số âm) không bị chặn vì số dư
    expect(voucherRedeemError({ ...v, balance: 100_000n }, { ...at, amount: -50_000n })).toBeNull();
  });
});

describe('Phase 151: khoá cửa thông minh', () => {
  const now = new Date('2026-12-13T05:00:00Z');
  const ago = (m: number) => new Date(now.getTime() - m * 60_000);
  it('tình trạng và lỗi theo tín hiệu cuối', () => {
    expect(lockHealth({ batteryPct: 80, lastHeartbeatAt: null }, now)).toBe('UNKNOWN');
    expect(lockHealth({ batteryPct: 80, lastHeartbeatAt: ago(10) }, now)).toBe('ONLINE');
    expect(lockHealth({ batteryPct: 19, lastHeartbeatAt: ago(10) }, now)).toBe('LOW_BATTERY');
    expect(lockHealth({ batteryPct: 19, lastHeartbeatAt: ago(31) }, now)).toBe('OFFLINE');
    expect(lockFaults({ batteryPct: 19, lastHeartbeatAt: ago(31) }, now)).toEqual(['OFFLINE', 'LOW_BATTERY']);
    expect(lockFaults({ batteryPct: 20, lastHeartbeatAt: ago(30) }, now)).toEqual([]);
  });
  it('giờ khách đến (giờ Việt Nam) và cửa sổ 4 giờ', () => {
    expect(expectedArrival('2026-12-13', null).toISOString()).toBe('2026-12-13T07:00:00.000Z');
    expect(expectedArrival('2026-12-13', '09:30').toISOString()).toBe('2026-12-13T02:30:00.000Z');
    expect(arrivalSoon(new Date('2026-12-13T09:00:00Z'), now)).toBe(true);
    expect(arrivalSoon(new Date('2026-12-13T09:01:00Z'), now)).toBe(false);
    expect(arrivalSoon(new Date('2026-12-13T03:00:00Z'), now)).toBe(true); // đã quá giờ đến
  });
  it('chỉ đóng lỗi khi tín hiệu cuối đã ổn', () => {
    expect(lockClearError('OFFLINE', { batteryPct: 80, lastHeartbeatAt: ago(45) }, now)).toMatch(/chưa có tín hiệu/);
    expect(lockClearError('OFFLINE', { batteryPct: 10, lastHeartbeatAt: ago(1) }, now)).toBeNull();
    expect(lockClearError('LOW_BATTERY', { batteryPct: 10, lastHeartbeatAt: ago(1) }, now)).toMatch(/Pin vẫn dưới 20%/);
    expect(lockClearError('LOW_BATTERY', { batteryPct: 95, lastHeartbeatAt: ago(1) }, now)).toBeNull();
  });
});

describe('Phase 152: dự phòng thuế', () => {
  it('kỳ GTGT tháng / quý trong năm tài chính', () => {
    expect(vatPeriodsOfYear(2026, 12, 'MONTHLY').map((p) => p.period).slice(0, 2)).toEqual(['2026-01', '2026-02']);
    expect(vatPeriodsOfYear(2026, 12, 'MONTHLY')[1]).toEqual({ period: '2026-02', from: '2026-02-01', to: '2026-02-28' });
    expect(citQuartersOfYear(2027, 3).map((q) => q.period)).toEqual(['2026-Q2', '2026-Q3', '2026-Q4', '2027-Q1']);
  });
  it('GTGT chuyển số còn được khấu trừ sang kỳ sau', () => {
    const s = vatSchedule([{ period: 'a', output: 10n, input: 30n }, { period: 'b', output: 50n, input: 10n }, { period: 'c', output: 5n, input: 0n }]);
    expect(s.map((r) => [r.payable, r.creditCarriedForward])).toEqual([[0n, 20n], [20n, 0n], [5n, 0n]]);
  });
  it('thuế suất TNDN theo doanh thu năm trước (Luật 67/2025) hoặc đặt tay', () => {
    expect(citRateBp(null)).toBe(2000);
    expect(citRateBp(3_000_000_000n)).toBe(1500);
    expect(citRateBp(3_000_000_001n)).toBe(1700);
    expect(citRateBp(50_000_000_001n)).toBe(2000);
    expect(citRateBp(1_000_000_000n, 2000)).toBe(2000);
  });
  it('tạm nộp quý = thuế luỹ kế trừ số đã nộp quý trước; kiểm 80%', () => {
    const rows = citProvisionalSchedule([
      { period: 'Q1', cumTaxable: 1_000_000_000n, paid: 200_000_000n, closed: true },
      { period: 'Q2', cumTaxable: 1_500_000_000n, paid: 0n, closed: true },
      { period: 'Q3', cumTaxable: 1_200_000_000n, paid: 0n, closed: false },
    ], 2000);
    expect(rows.map((r) => r.suggested)).toEqual([200_000_000n, 100_000_000n, 40_000_000n]);
    const a = citAnnualCheck(900_000_000n, 9, 2000, 100_000_000n);
    expect(a).toEqual({ annualTaxable: 1_200_000_000n, annualCit: 240_000_000n, minProvisional: 192_000_000n, shortfall: 92_000_000n });
  });
  it('khoản nộp gán cho kỳ đầu tiên có hạn từ ngày nộp; nhắc T−10', () => {
    const r = attributePayments(['2026-02-20', '2026-03-20'], [{ date: '2026-02-18', amount: 5n }, { date: '2026-02-25', amount: 7n }, { date: '2026-04-01', amount: 9n }]);
    expect(r).toEqual({ perPeriod: [5n, 7n], after: 9n });
    expect(taxFundingAlertDue('2026-12-20', '2026-12-09')).toBe(false);
    expect(taxFundingAlertDue('2026-12-20', '2026-12-10')).toBe(true);
    expect(taxFundingAlertDue('2026-12-01', '2026-12-10')).toBe(true);
  });
  it('chia khoản giữ tiền theo phần phát sinh của từng cơ sở', () => {
    expect(allocateByWeight(100n, [1n, 1n, 1n])).toEqual([34n, 33n, 33n]);
    expect(allocateByWeight(100n, [-5n, 0n])).toEqual([100n, 0n]);
    expect(allocateByWeight(90n, [2n, 1n, -1n])).toEqual([60n, 30n, 0n]);
  });
});
