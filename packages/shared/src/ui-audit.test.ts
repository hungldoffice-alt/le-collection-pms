import { describe, expect, it } from 'vitest';
import { checkinIdGuard, missingIdNames, nightAuditLagDays, slaCountdown, spaUtilizationPct, vatByRate, vnToday } from './ops-guardrails';

const at = (iso: string) => new Date(iso); // giờ UTC

describe('Rà giao diện 8 phân hệ: quy tắc dùng chung', () => {
  it('Kiểm toán đêm trễ: tính theo giờ Việt Nam, có giờ ân hạn buổi sáng', () => {
    expect(vnToday(at('2026-12-12T18:00:00Z'))).toBe('2026-12-13'); // 01:00 sáng 13/12 giờ VN
    expect(nightAuditLagDays('2026-12-12', at('2026-12-12T19:00:00Z'))).toBe(0); // 02:00 sáng 13/12: chưa trễ
    expect(nightAuditLagDays('2026-12-12', at('2026-12-13T08:40:00Z'))).toBe(1); // 15:40 ngày 13/12
    expect(nightAuditLagDays('2026-12-11', at('2026-12-13T08:40:00Z'))).toBe(2);
    expect(nightAuditLagDays('2026-12-13', at('2026-12-13T08:40:00Z'))).toBe(0);
    expect(nightAuditLagDays('2026-12-14', at('2026-12-13T08:40:00Z'))).toBe(0);
  });
  it('đếm ngược hạn tiếp nhận yêu cầu', () => {
    const now = at('2026-12-13T08:00:00Z');
    expect(slaCountdown('2026-12-13T08:12:05Z', now)).toEqual({ overdue: false, seconds: 725, text: 'còn 12:05' });
    expect(slaCountdown('2026-12-13T07:57:00Z', now).text).toBe('quá 3 phút');
    expect(slaCountdown('2026-12-13T06:30:00Z', now).text).toBe('quá 1 giờ 30 phút');
    expect(slaCountdown('2026-12-13T07:59:40Z', now).text).toBe('vừa quá hạn');
  });
  it('% sử dụng phòng trị liệu', () => {
    expect(spaUtilizationPct(330, 2, '09:00', '22:00')).toBe(21.2);
    expect(spaUtilizationPct(0, 0, '09:00', '22:00')).toBe(0);
    expect(spaUtilizationPct(5000, 1, '09:00', '22:00')).toBe(100);
  });
  it('tổng hợp thuế theo từng mức thuế suất', () => {
    const r = vatByRate([{ vatBp: 800, net: '1000000', vat: '80000' }, { vatBp: 1000, net: 500000n, vat: 50000n }, { vatBp: 800, net: '200000', vat: '16000' }]);
    expect(r).toEqual([{ vatBp: 1000, net: 500000n, vat: 50000n }, { vatBp: 800, net: 1200000n, vat: 96000n }]);
  });
  it('kiểm giấy tờ khi nhận phòng', () => {
    expect(checkinIdGuard(undefined)).toBe('warn');
    expect(checkinIdGuard('ON')).toBe('on');
    expect(checkinIdGuard('off')).toBe('off');
    expect(checkinIdGuard('x')).toBe('warn');
    expect(missingIdNames({ fullName: 'An', idNumber: null }, [])).toEqual(['An']);
    expect(missingIdNames({ fullName: 'An', idNumber: '001' }, [])).toEqual([]);
    expect(missingIdNames({ fullName: 'An', idNumber: '001' }, [{ fullName: 'An', idNumber: '001' }, { fullName: 'Bình', idNumber: ' ' }, { fullName: 'Chi', idNumber: null, leftAt: new Date() }])).toEqual(['Bình']);
  });
});
