import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Mã hoá số giấy tờ của khách (CCCD, hộ chiếu) trước khi ghi vào CSDL (Nghị định 13/2023).
 *
 * - Giá trị lưu: `pii1:<base64url(iv 12 byte | tag 16 byte | bản mã)>`, AES-256-GCM.
 * - Tìm theo số giấy tờ bằng chỉ mục mù: HMAC-SHA256 của số đã chuẩn hoá (bỏ khoảng trắng . - /, viết hoa), 64 ký tự hex.
 *   Cùng một số luôn ra cùng một chỉ mục, nhưng không suy ngược được số từ chỉ mục khi không có khoá.
 * - Khoá: GUEST_PII_ENC_KEY (chuỗi ngẫu nhiên ≥ 32 ký tự, vd `openssl rand -base64 32`). Khoá mã hoá và khoá chỉ mục được tách
 *   từ khoá này bằng HKDF nên không dùng chung byte. Mất khoá = không đọc lại được số giấy tờ: giữ một bản ngoài máy chủ.
 *   Chạy chính thức (NODE_ENV=production) mà thiếu khoá thì báo lỗi ngay, không lưu chữ thường.
 */
export const PII_PREFIX = 'pii1:';
const DEV_KEY = 'dev-only-guest-pii-key-do-not-use-in-production-0000';

let cached: { raw: string; enc: Buffer; mac: Buffer } | null = null;

function keys() {
  const raw = process.env.GUEST_PII_ENC_KEY ?? '';
  if (cached && cached.raw === raw) return cached;
  let material = raw;
  if (!material) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Thiếu GUEST_PII_ENC_KEY trong deploy/.env: tạo bằng `openssl rand -base64 32`, cất một bản ngoài máy chủ (xem docs/PII_ENCRYPTION.md)');
    }
    material = DEV_KEY;
  } else if (material.length < 32) {
    throw new Error('GUEST_PII_ENC_KEY phải dài ít nhất 32 ký tự');
  }
  const ikm = Buffer.from(material, 'utf8');
  const salt = Buffer.from('le-collection-pms/guest-pii', 'utf8');
  cached = {
    raw,
    enc: Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('enc:v1'), 32)),
    mac: Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('index:v1'), 32)),
  };
  return cached;
}

/** Kiểm tra khoá ngay khi khởi động (ném lỗi nếu thiếu khi chạy chính thức) */
export function assertPiiKey(): void {
  keys();
}

export const isEncryptedPii = (v: string | null | undefined): boolean => typeof v === 'string' && v.startsWith(PII_PREFIX);

/** Mã hoá. null / chuỗi rỗng giữ nguyên; giá trị đã mã hoá không mã hoá lần nữa. */
export function encryptPii(plain: string): string;
export function encryptPii(plain: string | null | undefined): string | null | undefined;
export function encryptPii(plain: string | null | undefined): string | null | undefined {
  if (plain == null || plain === '' || isEncryptedPii(plain)) return plain;
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keys().enc, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return PII_PREFIX + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url');
}

/** Giải mã. Giá trị chưa mã hoá (dữ liệu cũ trước khi chuyển đổi) trả nguyên. Sai khoá / dữ liệu hỏng: ném lỗi. */
export function decryptPii(v: string): string;
export function decryptPii(v: string | null | undefined): string | null | undefined;
export function decryptPii(v: string | null | undefined): string | null | undefined {
  if (!isEncryptedPii(v)) return v;
  const buf = Buffer.from((v as string).slice(PII_PREFIX.length), 'base64url');
  if (buf.length < 29) throw new Error('Số giấy tờ mã hoá bị hỏng');
  const d = createDecipheriv('aes-256-gcm', keys().enc, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
}

/** Chuẩn hoá như hàm lc_id_norm của CSDL: bỏ khoảng trắng . - /, viết hoa. Rỗng = null. */
export function normalizeIdNumber(v: string | null | undefined): string | null {
  const n = (v ?? '').replace(/[\s.\-/]/g, '').toUpperCase();
  return n || null;
}

/** Chỉ mục mù của số giấy tờ (64 ký tự hex). Số rỗng = null. */
export function idBlindIndex(v: string | null | undefined): string | null {
  const n = normalizeIdNumber(v);
  if (!n) return null;
  return createHmac('sha256', keys().mac).update(n, 'utf8').digest('hex');
}

/** Chỉ mục mù có dạng 64 ký tự hex (để phân biệt với chuẩn hoá chữ thường cũ) */
export const isBlindIndex = (v: string | null | undefined): boolean => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
