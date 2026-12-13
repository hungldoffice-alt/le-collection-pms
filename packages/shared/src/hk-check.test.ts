import { describe, expect, it } from 'vitest';
import { defectWorkOrderPriority, defectWorkOrderTitle, HK_VIDEO_RETENTION_DEFAULT_DAYS, precleanRequired, videoPurgeDue } from './hk-check';
import { isVideoMime, MEDIA_PRIVATE, MEDIA_SEALED, sniffMime, validateMedia } from './media';

const bmff = (brand: string, size = 64) => {
  const b = new Uint8Array(size);
  b.set([0, 0, 0, 24], 0);
  b.set([...'ftyp'].map((c) => c.charCodeAt(0)), 4);
  b.set([...brand].map((c) => c.charCodeAt(0)), 8);
  return b;
};
const DAY = 86_400_000;

describe('13/12/2026: ảnh, video kiểm tra phòng', () => {
  it('nhận diện video theo nội dung tệp: MP4, MOV của iPhone, WebM của Android', () => {
    expect(sniffMime(bmff('isom'))).toBe('video/mp4');
    expect(sniffMime(bmff('mp42'))).toBe('video/mp4');
    expect(sniffMime(bmff('qt  '))).toBe('video/quicktime');
    expect(sniffMime(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]))).toBe('video/webm');
    expect(isVideoMime('video/webm')).toBe(true);
    expect(isVideoMime('image/jpeg')).toBe(false);
  });

  it('video chỉ cho kiểm tra phòng / lỗi phòng, có giới hạn cỡ riêng; hai loại đều riêng tư, niêm phong', () => {
    expect(validateMedia(bmff('isom'), 'ROOM_GALLERY', 1000, 5000)).toEqual({ error: 'TYPE_NOT_ALLOWED' });
    expect(validateMedia(bmff('isom', 3000), 'HK_CHECK', 1000, 5000)).toEqual({ mime: 'video/mp4' });
    expect(validateMedia(bmff('isom', 6000), 'ROOM_DEFECT', 1000, 5000)).toEqual({ error: 'TOO_LARGE' });
    // ảnh vẫn theo giới hạn ảnh dù giới hạn video lớn hơn
    const jpg = new Uint8Array(3000);
    jpg.set([0xff, 0xd8, 0xff, 0xe0], 0);
    expect(validateMedia(jpg, 'HK_CHECK', 1000, 5000)).toEqual({ error: 'TOO_LARGE' });
    for (const c of ['HK_CHECK', 'ROOM_DEFECT']) {
      expect(MEDIA_PRIVATE).toContain(c);
      expect(MEDIA_SEALED).toContain(c);
    }
  });

  it('bắt buộc kiểm trước khi dọn chỉ với phòng khách vừa trả, chưa kiểm', () => {
    expect(precleanRequired('REQUIRED', { turnover: true, checkedToday: false })).toBe(true);
    expect(precleanRequired('REQUIRED', { turnover: true, checkedToday: true })).toBe(false);
    expect(precleanRequired('REQUIRED', { turnover: false, checkedToday: false })).toBe(false);
    expect(precleanRequired('OPTIONAL', { turnover: true, checkedToday: false })).toBe(false);
  });

  it('video tự xoá sau số ngày giữ (7–365), trừ khi lỗi phòng còn đang sửa; ảnh không tự xoá', () => {
    const now = new Date('2026-12-13T08:00:00Z');
    const v = (days: number, openDefect = false, mime = 'video/mp4') => ({ createdAt: new Date(now.getTime() - days * DAY), mime, openDefect });
    expect(videoPurgeDue(v(30), 30, now)).toBe(true);
    expect(videoPurgeDue(v(29), 30, now)).toBe(false);
    expect(videoPurgeDue(v(40, true), 30, now)).toBe(false);
    expect(videoPurgeDue(v(400, false, 'image/jpeg'), 30, now)).toBe(false);
    expect(videoPurgeDue(v(7), 1, now)).toBe(true); // dưới 7 ngày thì lấy 7
    expect(videoPurgeDue(v(6), 1, now)).toBe(false);
    expect(videoPurgeDue(v(HK_VIDEO_RETENTION_DEFAULT_DAYS), NaN, now)).toBe(true);
  });

  it('tiêu đề, mức ưu tiên phiếu kỹ thuật của lỗi phòng', () => {
    expect(defectWorkOrderTitle('203', 'PLUMBING', '  vòi sen   rỉ nước ')).toBe('Phòng 203 · Nước, bồn cầu, vòi sen: vòi sen rỉ nước');
    expect(defectWorkOrderTitle('V1', 'OTHER', 'x'.repeat(300))).toHaveLength(200);
    expect(defectWorkOrderPriority('HIGH')).toBe('HIGH');
    expect(defectWorkOrderPriority('MEDIUM')).toBe('NORMAL');
  });
});
