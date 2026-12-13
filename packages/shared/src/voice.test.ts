import { describe, expect, it } from 'vitest';
import { containsAmount, guestRequestDepartment, speakDate, speakable, speakerOnline, speakerTarget, splitForSpeech, voiceAutoText } from './voice';

describe('phát thông báo ra loa', () => {
  it('câu đọc tự động: không có tên khách, đọc ngày rõ ràng, báo dọn gấp khi có khách nhận hôm nay', () => {
    expect(voiceAutoText('HK_CHECKOUT_CLEAN', { rooms: ['203'], arrivingToday: [] })).toBe('Phòng 203 vừa trả phòng, cần dọn.');
    expect(voiceAutoText('HK_CHECKOUT_CLEAN', { rooms: ['203', '205'], arrivingToday: ['205'] })).toBe('Phòng 203 và 205 vừa trả, cần dọn gấp, có khách nhận hôm nay: phòng 205.');
    expect(voiceAutoText('GUEST_REQUEST', { room: '305', label: 'Thêm khăn tắm', preferredTime: '14:30' })).toBe('Phòng 305 yêu cầu: Thêm khăn tắm, lúc 14 giờ 30.');
    expect(voiceAutoText('KITCHEN_NEW_ORDER', { table: '5', items: [{ name: 'phở bò', quantity: 2 }, { name: 'cơm rang', quantity: 1 }] })).toBe('Bếp có món mới, bàn 5: 2 phở bò, 1 cơm rang.');
    const many = voiceAutoText('KITCHEN_NEW_ORDER', { items: Array.from({ length: 7 }, (_, i) => ({ name: `món ${i + 1}`, quantity: 1 })), checkNumber: 12 });
    expect(many).toContain('phiếu 12');
    expect(many).toContain('và 2 món khác');
    expect(voiceAutoText('FO_WEB_BOOKING', { checkIn: '2026-12-15', nights: 2, rooms: 1 })).toBe('Có đặt phòng mới qua web, nhận phòng ngày 15 tháng 12, 2 đêm.');
    expect(voiceAutoText('FO_TRANSFER_RECEIVED', { amountWords: 'hai triệu đồng', rooms: ['203'], match: 'MATCHED_PARTIAL' })).toBe('Đã nhận chuyển khoản hai triệu đồng, phòng 203. Khách chuyển còn thiếu, kiểm tra folio.');
    expect(voiceAutoText('ENG_FAULT', { title: 'Điều hoà không lạnh', asset: 'Điều hoà Daikin', location: 'phòng 203' })).toBe('Kỹ thuật có việc mới: Điều hoà không lạnh, Điều hoà Daikin, phòng 203.');
  });

  it('nhận ra số tiền để chặn ở loa khu khách, không nhầm số phòng hay số người', () => {
    for (const t of ['Thu 5.000.000đ', 'giá 500k nhé', 'còn 2 triệu', 'ba trăm nghìn đồng', '1,5 tr', '200.000 VND', '$20 tip', '300 ₫']) expect(containsAmount(t)).toBe(true);
    for (const t of ['Phòng 203 cần dọn', 'Nhà hàng đóng cửa lúc 22 giờ', 'Có 2 trẻ em ở sảnh', 'bàn 5 gọi 5 kẹo', 'Phòng 101 đang chờ']) expect(containsAmount(t)).toBe(false);
  });

  it('loa nào nhận thông báo nào: loa khu khách chỉ nhận câu dành cho khách', () => {
    const staffHk = { area: 'STAFF' as const, departments: ['HOUSEKEEPING'], isActive: true };
    const lobby = { area: 'GUEST' as const, departments: ['ALL'], isActive: true };
    expect(speakerTarget(staffHk, { department: 'HOUSEKEEPING', publicText: null })).toBe('text');
    expect(speakerTarget(staffHk, { department: 'KITCHEN', publicText: null })).toBeNull();
    expect(speakerTarget(staffHk, { department: 'ALL', publicText: null })).toBe('text');
    expect(speakerTarget(lobby, { department: 'ALL', publicText: null })).toBeNull();
    expect(speakerTarget(lobby, { department: 'ALL', publicText: 'Nhà hàng mở cửa' })).toBe('publicText');
    expect(speakerTarget({ ...staffHk, isActive: false }, { department: 'HOUSEKEEPING', publicText: null })).toBeNull();
    expect(guestRequestDepartment('MAINTENANCE')).toBe('ENGINEERING');
    expect(guestRequestDepartment('SPA')).toBeNull();
  });

  it('gọn chữ, chia câu dài để đọc, ngày, trạng thái máy loa', () => {
    expect(speakable('  a \n\t b  ')).toBe('a b');
    expect(speakable('x'.repeat(400))).toHaveLength(300);
    expect(speakDate('2026-01-05')).toBe('ngày 5 tháng 1');
    const parts = splitForSpeech(`Câu một. ${'từ '.repeat(80)}hết.`, 100);
    expect(parts[0]).toBe('Câu một.');
    expect(parts.every((p) => p.length <= 100)).toBe(true);
    const now = new Date('2026-12-12T10:00:00Z');
    expect(speakerOnline(new Date('2026-12-12T09:58:30Z'), now)).toBe(true);
    expect(speakerOnline(new Date('2026-12-12T09:56:00Z'), now)).toBe(false);
    expect(speakerOnline(null, now)).toBe(false);
  });
});
