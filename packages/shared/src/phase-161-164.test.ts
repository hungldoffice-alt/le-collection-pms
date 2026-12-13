import { describe, expect, it } from 'vitest';
import { addMonthsIso, capexAccountOk, gateBlocker, rampCap, rampStagesError, retentionAmount } from './preopening';

describe('Phase 161–164: mở cơ sở mới', () => {
  it('tài khoản hoá đơn dự án ngoài P&L vận hành', () => {
    expect(capexAccountOk('2413')).toBe(true);
    expect(capexAccountOk('242')).toBe(true);
    expect(capexAccountOk('211')).toBe(true);
    expect(capexAccountOk('642')).toBe(false);
    expect(capexAccountOk('627')).toBe(false);
  });

  it('cổng nghiệm thu theo thứ tự, hoàn thành cần mọi mốc khác', () => {
    const ms = [
      { id: 'a', gate: 'SITE_HANDOVER', status: 'CERTIFIED', name: 'Bàn giao' },
      { id: 'b', gate: 'FIT_OUT_50', status: 'PENDING', name: 'Hoàn thiện 50%' },
      { id: 'c', gate: 'MEP_COMMISSIONED', status: 'PENDING', name: 'MEP' },
      { id: 'x', gate: null, status: 'PENDING', name: 'Nội thất rời' },
      { id: 'd', gate: 'FINAL_ACCEPTANCE', status: 'PENDING', name: 'Hoàn thành' },
    ];
    expect(gateBlocker(ms[1], ms)).toBeNull();
    expect(gateBlocker(ms[2], ms)).toContain('Hoàn thiện 50%');
    expect(gateBlocker(ms[3], ms)).toBeNull();
    const all = ms.map((m) => (m.id === 'd' ? m : { ...m, status: m.id === 'x' ? 'PENDING' : 'CERTIFIED' }));
    expect(gateBlocker(all[4], all)).toContain('Nội thất rời');
    const done = ms.map((m) => (m.id === 'd' ? m : { ...m, status: 'CERTIFIED' }));
    expect(gateBlocker(done[4], done)).toBeNull();
  });

  it('tiền giữ lại làm tròn xuống, chặn ngoài 0–100%', () => {
    expect(retentionAmount(110_000_000n, 500)).toBe(5_500_000n);
    expect(retentionAmount(1_999n, 500)).toBe(99n);
    expect(retentionAmount(1_000n, 20_000)).toBe(1_000n);
    expect(retentionAmount(1_000n, -5)).toBe(0n);
  });

  it('hạn bảo hành cộng tháng, kẹp ngày cuối tháng', () => {
    expect(addMonthsIso('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsIso('2027-03-15', 12)).toBe('2028-03-15');
    expect(addMonthsIso('2028-02-29', 12)).toBe('2029-02-28');
    expect(addMonthsIso('2027-05-10', 0)).toBe('2027-05-10');
  });

  it('mở bán dần: trần theo giai đoạn đang áp, 100% hoặc trước giai đoạn đầu là không giới hạn', () => {
    const st = [{ fromDate: '2027-01-01', capPct: 30 }, { fromDate: '2027-01-15', capPct: 60 }, { fromDate: '2027-02-01', capPct: 100 }];
    expect(rampCap(st, '2026-12-31', 20)).toBeNull();
    expect(rampCap(st, '2027-01-01', 20)).toBe(6);
    expect(rampCap(st, '2027-01-20', 20)).toBe(12);
    expect(rampCap(st, '2027-02-01', 20)).toBeNull();
    expect(rampCap([{ fromDate: '2027-01-01', capPct: 34 }], '2027-01-02', 3)).toBe(1);
  });

  it('giai đoạn phải tăng dần và kết thúc ở 100%', () => {
    expect(rampStagesError([])).toBeTruthy();
    expect(rampStagesError([{ fromDate: '2027-01-01', capPct: 30 }])).toContain('100%');
    expect(rampStagesError([{ fromDate: '2027-01-01', capPct: 60 }, { fromDate: '2027-01-10', capPct: 30 }, { fromDate: '2027-01-20', capPct: 100 }])).toContain('tăng dần');
    expect(rampStagesError([{ fromDate: '2027-01-01', capPct: 30 }, { fromDate: '2027-01-01', capPct: 100 }])).toContain('trùng');
    expect(rampStagesError([{ fromDate: '2027-01-01', capPct: 30 }, { fromDate: '2027-01-15', capPct: 60 }, { fromDate: '2027-02-01', capPct: 100 }])).toBeNull();
  });
});
