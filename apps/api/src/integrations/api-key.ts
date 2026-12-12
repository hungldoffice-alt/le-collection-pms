import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Khoá API đối tác: lck_<prefix 10 hex>_<bí mật 43 ký tự base64url>. Chỉ lưu SHA-256 của phần bí mật. */
export const API_KEY_RE = /^lck_([a-f0-9]{10})_([A-Za-z0-9_-]{32,64})$/;

export function newApiKey(prefix = randomBytes(5).toString('hex')) {
  const secret = randomBytes(32).toString('base64url');
  return { prefix, secret, key: `lck_${prefix}_${secret}`, hash: hashSecret(secret) };
}

export const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

export function sameHash(a: string, b: string) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Khoá đúng primary, hoặc đúng secondary còn trong thời gian ân hạn sau khi xoay */
export function matchKey(k: { primaryHash: string; secondaryHash: string | null; secondaryExpiresAt: Date | null; revokedAt: Date | null }, secret: string, now = new Date()): 'primary' | 'secondary' | null {
  if (k.revokedAt) return null;
  const h = hashSecret(secret);
  if (sameHash(h, k.primaryHash)) return 'primary';
  if (k.secondaryHash && k.secondaryExpiresAt && k.secondaryExpiresAt > now && sameHash(h, k.secondaryHash)) return 'secondary';
  return null;
}

/** Thời gian ân hạn khoá cũ khi xoay (giờ): mặc định API_KEY_GRACE_HOURS = 24, tối đa 168 */
export const graceHours = (v?: number) => Math.min(Math.max(v ?? Number(process.env.API_KEY_GRACE_HOURS ?? 24), 0), 168);
