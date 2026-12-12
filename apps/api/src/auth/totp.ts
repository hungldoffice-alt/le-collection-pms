import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Phase 64: mã xác thực 2 lớp theo thời gian (TOTP, RFC 6238: HMAC-SHA1, 6 số, bước 30 giây) dùng được với
 * Google Authenticator, Microsoft Authenticator, 1Password… Không dùng thư viện ngoài.
 * Mã bí mật lưu trong CSDL đã mã hoá AES-256-GCM bằng khoá TOTP_ENC_KEY (hoặc suy ra từ JWT_SECRET).
 */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/=+$|\s/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of clean) {
    const i = B32.indexOf(c);
    if (i < 0) throw new Error('base32 không hợp lệ');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newSecret = () => base32Encode(randomBytes(20));

export function hotp(secret: string, counter: number, digits = 6): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const off = h[h.length - 1] & 15;
  const code = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(code % 10 ** digits).padStart(digits, '0');
}

export const stepOf = (ms: number) => Math.floor(ms / 30_000);

/** Kiểm mã, cho lệch ±window bước (đồng hồ điện thoại lệch). Trả bước khớp để chặn dùng lại, null nếu sai. */
export function verifyTotp(secret: string, code: string, now = Date.now(), window = 1): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const s = stepOf(now);
  for (let d = -window; d <= window; d++) {
    const want = Buffer.from(hotp(secret, s + d));
    if (timingSafeEqual(want, Buffer.from(code))) return s + d;
  }
  return null;
}

export function otpauthUri(secret: string, username: string, issuer = 'Le Collection PMS') {
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${username}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

function key() {
  const k = process.env.TOTP_ENC_KEY || process.env.JWT_SECRET || 'dev-only-secret-do-not-use-in-production-000000';
  return createHash('sha256').update(`totp:${k}`).digest();
}

export function sealSecret(secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}

export function openSecret(sealed: string): string {
  const [v, iv, tag, enc] = sealed.split(':');
  if (v !== 'v1') throw new Error('Định dạng mã bí mật không hỗ trợ');
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
}

export const hashRecovery = (code: string) => createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
export function newRecoveryCodes(n = 8): string[] {
  return Array.from({ length: n }, () => {
    const s = base32Encode(randomBytes(5)).slice(0, 8);
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

/** Vai trò bắt buộc bật 2 lớp (MFA_ENFORCE_ROLES, ví dụ "ADMIN,MANAGER,ACCOUNTANT"); trống = tự chọn */
export const mfaEnforcedRoles = () => (process.env.MFA_ENFORCE_ROLES ?? '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
