/**
 * Phase 82: nhận diện loại tệp bằng "magic bytes" (vài byte đầu tệp), không tin phần mở rộng hay Content-Type trình duyệt gửi.
 * Chỉ nhận JPEG, PNG, WebP (ảnh), PDF (thực đơn spa, sơ đồ tầng, bộ nhận diện) và video MP4 / WebM / MOV (chỉ ảnh kiểm tra phòng, báo lỗi phòng). SVG / HTML bị từ chối (có thể chứa mã chạy).
 */
export type MediaMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' | 'video/mp4' | 'video/webm' | 'video/quicktime';

export const MEDIA_EXT: Record<MediaMime, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
/** 13/12/2026: video ngắn kiểm tra phòng / báo lỗi phòng (MP4, WebM, MOV của iPhone) */
export const MEDIA_VIDEO: readonly MediaMime[] = ['video/mp4', 'video/webm', 'video/quicktime'];
export const isVideoMime = (m: string | null | undefined) => !!m && (MEDIA_VIDEO as readonly string[]).includes(m);

export const MEDIA_CATEGORIES = ['HERO', 'ROOM_GALLERY', 'SPA_MENU', 'BRAND_KIT', 'FLOOR_PLAN', 'INSPECTION', 'CERTIFICATE', 'DAMAGE', 'QA', 'LOCAL_PURCHASE', 'INCIDENT', 'ENVIRONMENT', 'LOST_FOUND', 'LAUNDRY', 'CONTRACT', 'FREIGHT', 'HK_CHECK', 'ROOM_DEFECT'] as const;
/** Loại chỉ dùng nội bộ: không bao giờ ra trang công khai, không hiện trong kho ảnh */
export const MEDIA_PRIVATE: readonly string[] = ['INSPECTION', 'CERTIFICATE', 'DAMAGE', 'QA', 'LOCAL_PURCHASE', 'INCIDENT', 'ENVIRONMENT', 'LOST_FOUND', 'LAUNDRY', 'CONTRACT', 'FREIGHT', 'HK_CHECK', 'ROOM_DEFECT'];
/** Phase 133: tệp hồ sơ sự cố niêm phong: không mở qua kho ảnh, chỉ qua hồ sơ sự cố (có quyền, ghi nhật ký). Phase 137: bản scan chứng từ CTNH chỉ mở qua sổ môi trường. Phase 149: ảnh đồ thất lạc chỉ mở qua sổ đồ thất lạc. Phase 154-155: ảnh đồ giặt / chữ ký giao nhận, tệp hợp đồng ký số chỉ mở qua màn hình riêng */
export const MEDIA_SEALED: readonly string[] = ['INCIDENT', 'ENVIRONMENT', 'LOST_FOUND', 'LAUNDRY', 'CONTRACT', 'HK_CHECK', 'ROOM_DEFECT'];
export type MediaCategoryCode = (typeof MEDIA_CATEGORIES)[number];

export const MEDIA_CATEGORY_LABEL: Record<MediaCategoryCode, string> = {
  HERO: 'Ảnh đại diện',
  ROOM_GALLERY: 'Ảnh hạng phòng',
  SPA_MENU: 'Thực đơn spa',
  BRAND_KIT: 'Bộ nhận diện',
  FLOOR_PLAN: 'Sơ đồ mặt bằng',
  INSPECTION: 'Ảnh kiểm tra',
  CERTIFICATE: 'Biên bản nghiệm thu',
  DAMAGE: 'Ảnh hư hỏng khi trả phòng',
  QA: 'Ảnh kiểm tra chất lượng (QA / CAPA)',
  LOCAL_PURCHASE: 'Ảnh nhận hàng mua không hoá đơn',
  INCIDENT: 'Tệp hồ sơ sự cố khách (niêm phong)',
  ENVIRONMENT: 'Phiếu kết quả quan trắc, chứng từ chất thải nguy hại',
  LOST_FOUND: 'Ảnh đồ thất lạc (niêm phong)',
  LAUNDRY: 'Ảnh đồ giặt trước khi giặt, chữ ký giao nhận khách sỉ',
  CONTRACT: 'Tệp hợp đồng điện tử đã ký số',
  FREIGHT: 'Ảnh dỡ hàng ra đảo (hàng hỏng, thiếu, niêm phong)',
  HK_CHECK: 'Ảnh, video kiểm tra phòng trước khi dọn',
  ROOM_DEFECT: 'Ảnh, video báo lỗi phòng',
};

/** Loại nào được nhận định dạng gì: ảnh phòng / ảnh chính chỉ là ảnh; thực đơn, sơ đồ, bộ nhận diện nhận thêm PDF */
export const MEDIA_ALLOWED: Record<MediaCategoryCode, MediaMime[]> = {
  HERO: ['image/jpeg', 'image/png', 'image/webp'],
  ROOM_GALLERY: ['image/jpeg', 'image/png', 'image/webp'],
  SPA_MENU: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  BRAND_KIT: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  FLOOR_PLAN: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  INSPECTION: ['image/jpeg', 'image/png', 'image/webp'],
  CERTIFICATE: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  DAMAGE: ['image/jpeg', 'image/png', 'image/webp'],
  QA: ['image/jpeg', 'image/png', 'image/webp'],
  LOCAL_PURCHASE: ['image/jpeg', 'image/png', 'image/webp'],
  INCIDENT: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  ENVIRONMENT: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  LOST_FOUND: ['image/jpeg', 'image/png', 'image/webp'],
  LAUNDRY: ['image/jpeg', 'image/png', 'image/webp'],
  FREIGHT: ['image/jpeg', 'image/png', 'image/webp'],
  CONTRACT: ['application/pdf'],
  HK_CHECK: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'],
  ROOM_DEFECT: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'],
};

const starts = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);

export function sniffMime(b: Uint8Array): MediaMime | null {
  if (starts(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts(b, [0x52, 0x49, 0x46, 0x46]) && starts(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (starts(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  // ISO BMFF: "ftyp" ở byte 4; nhãn "qt  " là MOV của iPhone, còn lại (isom, mp41, mp42, avc1, iso5…) là MP4
  if (starts(b, [0x66, 0x74, 0x79, 0x70], 4) && b.length >= 12) return starts(b, [0x71, 0x74, 0x20, 0x20], 8) ? 'video/quicktime' : 'video/mp4';
  // Matroska / WebM: EBML 1A 45 DF A3 (MediaRecorder của Chrome, Android)
  if (starts(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  return null;
}

/** Kích thước ảnh đọc từ phần đầu tệp (không giải mã ảnh). null nếu không đọc được. */
export function imageSize(b: Uint8Array, mime: MediaMime): { width: number; height: number } | null {
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u32be = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (mime === 'image/png') return b.length >= 24 ? { width: u32be(16), height: u32be(20) } : null;
  if (mime === 'image/jpeg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      const len = u16be(i + 2);
      // SOF0..SOF15 trừ DHT(C4), JPG(C8), DAC(CC)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: u16be(i + 5), width: u16be(i + 7) };
      i += 2 + len;
    }
    return null;
  }
  if (mime === 'image/webp' && b.length >= 30) {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === 'VP8X') return { width: 1 + u24le(24), height: 1 + u24le(27) };
    if (chunk === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

/** Kiểm một tệp tải lên: đúng loại cho phép, không rỗng, không quá cỡ. Trả mã lỗi (để API dịch) hoặc null. */
export function validateMedia(b: Uint8Array, category: MediaCategoryCode, maxBytes: number, videoMaxBytes = maxBytes): { mime: MediaMime } | { error: 'EMPTY' | 'TOO_LARGE' | 'UNKNOWN_TYPE' | 'TYPE_NOT_ALLOWED' } {
  if (!b.length) return { error: 'EMPTY' };
  if (b.length > Math.max(maxBytes, videoMaxBytes)) return { error: 'TOO_LARGE' };
  const mime = sniffMime(b);
  if (!mime) return { error: 'UNKNOWN_TYPE' };
  if (!MEDIA_ALLOWED[category].includes(mime)) return { error: 'TYPE_NOT_ALLOWED' };
  // video có giới hạn riêng (MEDIA_VIDEO_MAX_BYTES); ảnh, PDF giữ MEDIA_MAX_BYTES
  if (b.length > (isVideoMime(mime) ? videoMaxBytes : maxBytes)) return { error: 'TOO_LARGE' };
  return { mime };
}
