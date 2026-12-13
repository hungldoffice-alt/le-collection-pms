import { describe, expect, it } from 'vitest';
import { commissionOf, isStopKeyword, isWinbackCode, pct1, prearrivalState, replyWindow, softHoldDeposit, softHoldMinutes, winbackValidUntil, winbackWindowFor } from './guest-journey';

describe('Phase 165–168: hành trình khách trực tiếp', () => {
  it('khung trả lời tự do theo kênh', () => {
    const at = new Date('2027-01-10T08:00:00Z');
    expect(replyWindow('WHATSAPP', at, new Date('2027-01-11T07:59:00Z')).open).toBe(true);
    expect(replyWindow('WHATSAPP', at, new Date('2027-01-11T08:01:00Z')).open).toBe(false);
    expect(replyWindow('ZALO', at, new Date('2027-01-12T07:00:00Z')).open).toBe(true);
    expect(replyWindow('ZALO', at, new Date('2027-01-12T09:00:00Z')).open).toBe(false);
    expect(replyWindow('WEBCHAT', null).open).toBe(false);
  });

  it('nhận ra từ ngừng nhận tin, có dấu hay không dấu', () => {
    for (const s of ['STOP', 'Hủy', 'huỷ', ' DỪNG ', 'dung gui', 'Unsubscribe!']) expect(isStopKeyword(s)).toBe(true);
    for (const s of ['Cho mình hủy đặt phòng ngày 12', 'stop by tomorrow', 'phòng còn không']) expect(isStopKeyword(s)).toBe(false);
  });

  it('giữ phòng mềm: phút giữ và tiền cọc', () => {
    expect(softHoldMinutes(undefined)).toBe(15);
    expect(softHoldMinutes('30')).toBe(30);
    expect(softHoldMinutes('2')).toBe(15);
    expect(softHoldMinutes('abc')).toBe(15);
    expect(softHoldDeposit({ firstNight: 1_200_000n, total: 3_600_000n, pct: 0 })).toBe(1_200_000n);
    expect(softHoldDeposit({ firstNight: 1_200_000n, total: 3_333_333n, pct: 30 })).toBe(1_000_000n);
    expect(softHoldDeposit({ firstNight: 1_200_000n, total: 1_000_000n, pct: 0 })).toBe(1_000_000n);
  });

  it('trạng thái liên kết nhận phòng trước', () => {
    expect(prearrivalState(null)).toBe('NOT_SENT');
    const t = new Date('2027-01-01T00:00:00Z');
    const later = new Date('2027-01-02T00:00:00Z');
    expect(prearrivalState({ openedAt: null, submittedAt: null, reviewedAt: null })).toBe('SENT');
    expect(prearrivalState({ openedAt: t, submittedAt: null, reviewedAt: null })).toBe('OPENED');
    expect(prearrivalState({ openedAt: t, submittedAt: t, reviewedAt: null })).toBe('SUBMITTED');
    expect(prearrivalState({ openedAt: t, submittedAt: t, reviewedAt: later })).toBe('REVIEWED');
    // khách sửa lại sau khi lễ tân đã xem: cần xem lại
    expect(prearrivalState({ openedAt: t, submittedAt: later, reviewedAt: t })).toBe('SUBMITTED');
  });

  it('mốc mời quay lại 90 / 180 ngày, có khoảng gửi bù 7 ngày', () => {
    expect(winbackWindowFor('2027-01-01', '2027-03-31')).toBe(null);
    expect(winbackWindowFor('2027-01-01', '2027-04-01')).toBe('D90');
    expect(winbackWindowFor('2027-01-01', '2027-04-07')).toBe('D90');
    expect(winbackWindowFor('2027-01-01', '2027-04-08')).toBe(null);
    expect(winbackWindowFor('2027-01-01', '2027-06-30')).toBe('D180');
    expect(winbackValidUntil('2027-04-01', 60)).toBe('2027-05-31');
    expect(winbackValidUntil('2027-04-01', 5)).toBe('2027-05-31');
    expect(isWinbackCode('wb7k3m9q')).toBe(true);
    expect(isWinbackCode('WB0O1I23')).toBe(false);
    expect(isWinbackCode('SUMMER')).toBe(false);
  });

  it('hoa hồng tránh được và tỉ lệ', () => {
    expect(commissionOf(10_000_000n, 1800)).toBe(1_800_000n);
    expect(pct1(1, 3)).toBe(33.3);
    expect(pct1(0, 0)).toBe(null);
  });
});
