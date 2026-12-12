/**
 * Phase 52: vai trò tiến trình API khi chạy nhiều bản sao.
 * - all (mặc định, một máy chủ): phục vụ HTTP và chạy tác vụ nền.
 * - api: chỉ phục vụ HTTP / realtime, không chạy tác vụ nền theo lịch, không xử lý hàng đợi (cần ít nhất một tiến trình worker).
 * - worker: không mở cổng HTTP (dist/worker.js), chạy tác vụ nền và xử lý hàng đợi việc nặng.
 */
export type ApiRole = 'all' | 'api' | 'worker';

export function apiRole(env = process.env.API_ROLE): ApiRole {
  const v = (env ?? '').trim().toLowerCase();
  return v === 'api' || v === 'worker' ? v : 'all';
}

/** Tiến trình này có chạy tác vụ nền theo lịch (setInterval) và xử lý hàng đợi không */
export const runsBackground = () => apiRole() !== 'api';
