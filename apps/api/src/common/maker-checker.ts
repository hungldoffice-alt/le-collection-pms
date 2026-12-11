import { ForbiddenException } from '@nestjs/common';
import { MAKER_CHECKER_ACTIONS, validateMakerChecker, type SensitiveAction } from '@lc/shared';

/**
 * Kiểm soát hai người: người duyệt (checker) phải khác mọi người đã lập hoặc sửa (makers).
 * So theo tài khoản, nên quản trị và người kiêm nhiều chức danh cũng không tự duyệt được việc của mình.
 * Maker trống (chứng từ do hệ thống sinh, dữ liệu cũ) được bỏ qua.
 */
export function assertMakerChecker(makers: (string | null | undefined)[], checker: string, action: SensitiveAction, hint: string): void {
  for (const m of makers) {
    if (!m?.trim()) continue;
    const r = validateMakerChecker(m, checker, action);
    if (!r.ok) throw new ForbiddenException(`${MAKER_CHECKER_ACTIONS[action]} cần hai người: ${hint}`);
  }
}
