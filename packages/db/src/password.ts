import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';

/** Băm mật khẩu bằng scrypt (N=16384, r=8, p=1), lưu dạng "scrypt$<salt hex>$<hash hex>". */
export function hashPassword(pw: string): string {
  if (pw.length < 8) throw new RangeError('Mật khẩu tối thiểu 8 ký tự');
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 32);
  return ['scrypt', salt.toString('hex'), hash.toString('hex')].join('$');
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, saltHex, hashHex] = stored.split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expect = Buffer.from(hashHex, 'hex');
  const got = scryptSync(pw, Buffer.from(saltHex, 'hex'), expect.length);
  return timingSafeEqual(expect, got);
}
