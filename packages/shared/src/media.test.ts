import { describe, expect, it } from 'vitest';
import { imageSize, sniffMime, validateMedia } from './media';
import { evaluateInspectionReadings, INSPECTION_CHECKLIST, INSPECTION_GAUGE_ITEM, inspectionPeriodKey, inspectionPeriodLabel, inspectionPeriodRange, previousInspectionPeriod } from './inspection';
import { PRINT_EN, PRINT_VI, printLabel, parsePrintLang, vndWordsEn, printPaymentMethod } from './print-i18n';

const png = (w: number, h: number) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  b.set([(w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, (h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255], 16);
  return b;
};
const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);
const enc = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

describe('Phase 82 magic bytes', () => {
  it('nhận diện đúng loại, bỏ qua phần mở rộng', () => {
    expect(sniffMime(png(10, 20))).toBe('image/png');
    expect(sniffMime(jpeg(10, 20))).toBe('image/jpeg');
    expect(sniffMime(enc('%PDF-1.7\n'))).toBe('application/pdf');
    expect(sniffMime(enc('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffMime(enc('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(sniffMime(enc('<html><script>'))).toBeNull();
    expect(sniffMime(enc('MZ\x90\0'))).toBeNull();
  });
  it('đọc kích thước PNG / JPEG', () => {
    expect(imageSize(png(1920, 1080), 'image/png')).toEqual({ width: 1920, height: 1080 });
    expect(imageSize(jpeg(800, 600), 'image/jpeg')).toEqual({ width: 800, height: 600 });
  });
  it('PDF không được làm ảnh phòng; quá cỡ / rỗng bị chặn', () => {
    expect(validateMedia(enc('%PDF-1.4'), 'ROOM_GALLERY', 1000)).toEqual({ error: 'TYPE_NOT_ALLOWED' });
    expect(validateMedia(enc('%PDF-1.4'), 'SPA_MENU', 1000)).toEqual({ mime: 'application/pdf' });
    expect(validateMedia(png(1, 1), 'HERO', 10)).toEqual({ error: 'TOO_LARGE' });
    expect(validateMedia(new Uint8Array(), 'HERO', 10)).toEqual({ error: 'EMPTY' });
    expect(validateMedia(enc('GIF89a'), 'HERO', 1000)).toEqual({ error: 'UNKNOWN_TYPE' });
  });
});

describe('Phase 83 kỳ kiểm tra', () => {
  // 2026-12-12 07:00 UTC = 14:00 giờ VN
  const at = new Date('2026-12-12T07:00:00Z');
  it('ca, ngày, tuần, tháng theo giờ VN', () => {
    expect(inspectionPeriodKey('SHIFT', at)).toBe('2026-12-12#S2');
    expect(inspectionPeriodKey('SHIFT', new Date('2026-12-12T20:00:00Z'))).toBe('2026-12-12#S3'); // 03:00 ngày 13 thuộc ca đêm ngày 12
    expect(inspectionPeriodKey('SHIFT', new Date('2026-12-11T23:30:00Z'))).toBe('2026-12-12#S1'); // 06:30 VN
    expect(inspectionPeriodKey('DAILY', new Date('2026-12-12T18:00:00Z'))).toBe('2026-12-13');
    expect(inspectionPeriodKey('WEEKLY', at)).toBe('2026-W50');
    expect(inspectionPeriodKey('MONTHLY', at)).toBe('2026-12');
  });
  it('[143] khoá kỳ viết cho người đọc, ngày theo dd/mm/yyyy', () => {
    expect(inspectionPeriodLabel(inspectionPeriodKey('SHIFT', at))).toBe('ca 14:00–22:00 ngày 12/12/2026');
    expect(inspectionPeriodLabel('2026-12-12#S3')).toBe('ca 22:00–06:00 ngày 12/12/2026');
    expect(inspectionPeriodLabel(inspectionPeriodKey('DAILY', at))).toBe('ngày 12/12/2026');
    expect(inspectionPeriodLabel(inspectionPeriodKey('WEEKLY', at))).toBe('tuần 50 năm 2026');
    expect(inspectionPeriodLabel('2027-W01')).toBe('tuần 1 năm 2027');
    expect(inspectionPeriodLabel(inspectionPeriodKey('MONTHLY', at))).toBe('tháng 12/2026');
    expect(inspectionPeriodLabel('khác')).toBe('khác');
    // trang quét tem dựa vào mục này để không hỏi kim áp suất hai lần
    expect(INSPECTION_CHECKLIST.FIRE_EXTINGUISHER).toContain(INSPECTION_GAUGE_ITEM);
  });
  it('khoảng thời gian và kỳ trước', () => {
    const r = inspectionPeriodRange('SHIFT', new Date('2026-12-12T20:00:00Z'));
    expect(r.start.toISOString()).toBe('2026-12-12T15:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-12-12T23:00:00.000Z');
    const p = previousInspectionPeriod('SHIFT', at);
    expect(p.key).toBe('2026-12-12#S1');
    expect(p.start.toISOString()).toBe('2026-12-11T23:00:00.000Z');
    expect(previousInspectionPeriod('DAILY', at).key).toBe('2026-12-11');
    expect(previousInspectionPeriod('MONTHLY', at).key).toBe('2026-11');
    expect(inspectionPeriodRange('WEEKLY', at).start.toISOString()).toBe('2026-12-06T17:00:00.000Z'); // thứ Hai 07/12 00:00 VN
  });
  it('số đo hồ bơi / máy phát ngoài ngưỡng => bất thường', () => {
    expect(evaluateInspectionReadings('POOL', { ph: 7.4, chlorinePpm: 2 })).toEqual({ missing: [], issues: [] });
    expect(evaluateInspectionReadings('POOL', { ph: 8.1, chlorinePpm: 0.4 }).issues).toHaveLength(2);
    expect(evaluateInspectionReadings('POOL', {}).missing).toEqual(['ph', 'chlorinePpm']);
    expect(evaluateInspectionReadings('GENERATOR', { fuelPct: 30 }).issues).toHaveLength(1);
    expect(evaluateInspectionReadings('FIRE_EXTINGUISHER', { pressureOk: false }).issues).toEqual(['Áp suất bình không đạt']);
    expect(evaluateInspectionReadings('SMOKE_DETECTOR', null)).toEqual({ missing: [], issues: [] });
  });
});

describe('Phase 84 từ điển bản in', () => {
  it('hai ngôn ngữ đủ khoá, không rỗng', () => {
    expect(Object.keys(PRINT_EN).sort()).toEqual(Object.keys(PRINT_VI).sort());
    for (const d of [PRINT_VI, PRINT_EN]) for (const v of Object.values(d)) expect(v.trim()).not.toBe('');
  });
  it('chế độ vi / en / both', () => {
    expect(printLabel('vi', 'guest')).toBe('Khách');
    expect(printLabel('en', 'guest')).toBe('Guest');
    expect(printLabel('both', 'guest')).toBe('Khách / Guest');
    expect(printLabel('both', 'email')).toBe('Email');
    expect(parsePrintLang('fr')).toBe('both');
    expect(parsePrintLang('en')).toBe('en');
    expect(printPaymentMethod('en', 'CASH')).toBe('Cash');
  });
  it('số tiền bằng chữ tiếng Anh', () => {
    expect(vndWordsEn(1250000)).toBe('One million two hundred and fifty thousand dong');
    expect(vndWordsEn('3000000000')).toBe('Three billion dong');
    expect(vndWordsEn(0)).toBe('Zero dong');
    expect(vndWordsEn(115)).toBe('One hundred and fifteen dong');
  });
});
