import { PrismaService, type Tx } from '../prisma/prisma.service';

/** Phase 70: hàm rời về phiên đăng nhập (không phụ thuộc realtime, để AuthGuard / hr / access dùng mà không vòng import) */

/** Thời hạn phiên theo JWT_EXPIRES_IN (12h, 30m, 7d hoặc số giây) */
export function sessionTtlMs(v = process.env.JWT_EXPIRES_IN ?? '12h'): number {
  const m = /^(\d+)\s*([smhd]?)$/.exec(v.trim());
  if (!m) return 12 * 3600_000;
  const n = +m[1];
  return n * ({ '': 1000, s: 1000, m: 60_000, h: 3600_000, d: 86_400_000 } as const)[m[2] as '' | 's' | 'm' | 'h' | 'd'];
}

/** Mã thiết bị trình duyệt / ứng dụng gửi (cookie lc_did → X-Device-Id). Không phải dữ liệu nhận dạng cá nhân. */
export function cleanDeviceId(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  return /^[A-Za-z0-9_-]{8,64}$/.test(s) ? s : null;
}

export type DeviceInfo = { ip?: string; ua?: string; deviceId?: string | null };

const LAST_ACTIVE_EVERY_MS = 5 * 60_000;

/** Khoá tài khoản, nghỉ việc, đổi / đặt lại mật khẩu: đánh dấu mọi phiên còn mở là đã thu hồi (token đã vô hiệu nhờ tokenVersion) */
export async function revokeAllSessionsTx(tx: Tx, userId: string, by: string, reason: string, keepSid?: string) {
  await tx.userSession.updateMany({ where: { userId, revokedAt: null, ...(keepSid ? { id: { not: keepSid } } : {}) }, data: { revokedAt: new Date(), revokedBy: by, revokeReason: reason } });
}

/**
 * Gọi trong AuthGuard.authenticate (hàm rời để guard không phụ thuộc vòng với realtime): phiên phải còn, chưa thu hồi.
 * Cập nhật lần hoạt động cuối tối đa 5 phút một lần (hoặc khi đổi IP). Trả lý do từ chối hoặc null.
 */
export async function checkSession(prisma: PrismaService, sid: string, userId: string, ip?: string): Promise<string | null> {
  const s = await prisma.userSession.findUnique({ where: { id: sid }, select: { userId: true, revokedAt: true, lastActiveAt: true, lastIp: true } });
  if (!s || s.userId !== userId) return 'Phiên đăng nhập không còn, vui lòng đăng nhập lại';
  if (s.revokedAt) return 'Phiên đăng nhập trên thiết bị này đã bị thu hồi, vui lòng đăng nhập lại';
  if (Date.now() - s.lastActiveAt.getTime() > LAST_ACTIVE_EVERY_MS || (ip && ip !== s.lastIp)) {
    void prisma.userSession.update({ where: { id: sid }, data: { lastActiveAt: new Date(), ...(ip ? { lastIp: ip } : {}) } }).catch(() => undefined);
  }
  return null;
}
