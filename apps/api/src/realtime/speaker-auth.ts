import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Khoá của máy loa thông báo: "<mã loa>.<bí mật>". Máy loa không đăng nhập tài khoản nhân viên (máy đặt ở bếp, sảnh,
 * không ai trông) nên chỉ nghe được thông báo của chính nó, không mở được màn hình hay dữ liệu nào khác của PMS.
 * Máy chủ chỉ giữ sha256 của bí mật; thu hồi loa = xoá hash.
 */
export const SPEAKER_KEY_RE = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32,64})$/;

export function newSpeakerSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSpeakerSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export type SpeakerIdentity = { id: string; propertyId: string; name: string; area: 'STAFF' | 'GUEST'; departments: string[] };

/** Kiểm khoá máy loa; sai, đã thu hồi hoặc đã tắt thì trả null */
export async function verifySpeakerKey(prisma: PrismaService, key: unknown): Promise<SpeakerIdentity | null> {
  if (typeof key !== 'string') return null;
  const m = SPEAKER_KEY_RE.exec(key.trim());
  if (!m) return null;
  const s = await prisma.announcementSpeaker.findUnique({ where: { id: m[1] }, select: { id: true, propertyId: true, name: true, area: true, departments: true, secretHash: true, isActive: true } }).catch(() => null);
  if (!s || !s.isActive || !s.secretHash || !sameHash(s.secretHash, hashSpeakerSecret(m[2]))) return null;
  return { id: s.id, propertyId: s.propertyId, name: s.name, area: s.area, departments: s.departments };
}
