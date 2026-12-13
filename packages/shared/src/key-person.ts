/**
 * Phase 159: người giữ vị trí then chốt và người dự phòng đã được đào tạo / chứng nhận.
 * Mỗi cơ sở (hoặc toàn chuỗi) cần ít nhất một người chính và một người dự phòng còn hiệu lực cho các vị trí then chốt;
 * thiếu dự phòng là "điểm hỏng đơn lẻ" (ZERO_BACKUP_COVERAGE). Quyền tạm thời (quyền thay) có thời hạn, hết hạn tự thu hồi.
 */
export const KEY_ROLES = ['CHIEF_ACCOUNTANT', 'NIGHT_AUDITOR', 'HEAD_HOUSEKEEPER', 'CHIEF_ENGINEER', 'PLANT_SUPERVISOR'] as const;
export type KeyRole = (typeof KEY_ROLES)[number];
export const KEY_ROLE_LABEL: Record<KeyRole, string> = {
  CHIEF_ACCOUNTANT: 'Kế toán trưởng',
  NIGHT_AUDITOR: 'Kiểm toán đêm',
  HEAD_HOUSEKEEPER: 'Trưởng buồng phòng',
  CHIEF_ENGINEER: 'Trưởng kỹ thuật',
  PLANT_SUPERVISOR: 'Trưởng xưởng (giặt / nước)',
};
/** Kế toán trưởng phủ cả pháp nhân: gán toàn chuỗi được tính cho mọi cơ sở */
export const KEY_ROLE_CHAIN_OK: readonly KeyRole[] = ['CHIEF_ACCOUNTANT'];

export interface KeyAssignment {
  kind: 'PRIMARY' | 'BACKUP';
  employeeId: string;
  /** null = đã nghỉ / không còn làm */
  active: boolean;
  validUntil: string | null;
}
export type CoverageFlag = 'OK' | 'ZERO_BACKUP_COVERAGE' | 'NO_PRIMARY';
export function keyRoleCoverage(rows: readonly KeyAssignment[], today: string): { primaries: number; backups: number; flag: CoverageFlag } {
  const live = rows.filter((r) => r.active && (!r.validUntil || r.validUntil >= today));
  const primaryIds = new Set(live.filter((r) => r.kind === 'PRIMARY').map((r) => r.employeeId));
  // người dự phòng phải là người khác người chính
  const backupIds = new Set(live.filter((r) => r.kind === 'BACKUP' && !primaryIds.has(r.employeeId)).map((r) => r.employeeId));
  const flag: CoverageFlag = !primaryIds.size ? 'NO_PRIMARY' : !backupIds.size ? 'ZERO_BACKUP_COVERAGE' : 'OK';
  return { primaries: primaryIds.size, backups: backupIds.size, flag };
}
export const COVERAGE_FLAG_LABEL: Record<CoverageFlag, string> = { OK: 'Đủ người dự phòng', ZERO_BACKUP_COVERAGE: 'Không có người dự phòng', NO_PRIMARY: 'Chưa có người phụ trách' };

export const ACTING_MAX_DAYS_DEFAULT = 30;
/** Kiểm khung thời gian quyền thay: bắt đầu không quá 1 ngày trong quá khứ, kết thúc sau bắt đầu, không quá maxDays */
export function actingWindowError(startsAt: Date, endsAt: Date, now: Date, maxDays = ACTING_MAX_DAYS_DEFAULT): string | null {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return 'Thời gian không hợp lệ';
  if (startsAt.getTime() < now.getTime() - 86_400_000) return 'Không lùi ngày bắt đầu quá 1 ngày';
  if (endsAt <= startsAt) return 'Thời điểm kết thúc phải sau thời điểm bắt đầu';
  if (endsAt <= now) return 'Thời điểm kết thúc đã qua';
  if (endsAt.getTime() - startsAt.getTime() > maxDays * 86_400_000) return `Quyền thay tối đa ${maxDays} ngày, gia hạn bằng lần giao mới`;
  return null;
}
export const actingActive = (d: { startsAt: Date; endsAt: Date; revokedAt: Date | null }, now: Date) => !d.revokedAt && d.startsAt <= now && now < d.endsAt;
