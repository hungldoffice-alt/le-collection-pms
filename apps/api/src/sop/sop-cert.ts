import { ForbiddenException, SetMetadata } from '@nestjs/common';
import { sopLabel, type SopCode } from '@lc/shared';
import { can, type AuthUser } from '../auth/auth.types';
import type { PrismaService, Tx } from '../prisma/prisma.service';

export const SOP_META = 'lc:sop';

/** Route rủi ro cao: người thao tác cần chứng chỉ SOP còn hạn (khi SOP_CERT_ENFORCE bật mã này). Kiểm trong AuthGuard sau @Perm. */
export const RequireSopCert = (code: SopCode) => SetMetadata(SOP_META, code);

export function sopEnforced(code: string, env = process.env.SOP_CERT_ENFORCE) {
  const v = (env ?? '').trim();
  if (!v) return false;
  if (v.toLowerCase() === 'all') return true;
  return v.split(',').map((s) => s.trim().toUpperCase()).includes(code);
}

/**
 * Chặn khi chưa có chứng chỉ: tài khoản quản trị chuỗi (không gắn nhân viên) được bỏ qua; tài khoản khác phải gắn hồ sơ
 * nhân viên có chứng chỉ chưa thu hồi, đã hiệu lực, chưa hết hạn.
 */
export async function assertSopCert(db: PrismaService | Tx, user: AuthUser | undefined, code: SopCode, now = new Date()) {
  if (!sopEnforced(code)) return;
  if (!user) return; // tác vụ hệ thống (chạy theo lịch) không qua đây
  if (can(user, [], null)) return;
  const emp = await db.employee.findUnique({ where: { userId: user.id }, select: { id: true } });
  const ok =
    emp &&
    (await db.sopCertification.findFirst({ where: { employeeId: emp.id, sopCode: code, revokedAt: null, certifiedAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } }));
  if (!ok) throw new ForbiddenException(`Cần chứng chỉ SOP "${sopLabel(code)}" còn hạn mới được thao tác này. Quản lý cấp chứng chỉ ở Nhân sự > Chứng chỉ SOP`);
}
