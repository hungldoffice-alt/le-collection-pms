export const CONTRACT_VI: Record<string, string> = { PROBATION: 'Thử việc', FIXED_TERM: 'Xác định thời hạn', INDEFINITE: 'Không xác định thời hạn', SEASONAL: 'Thời vụ' };
export const LEAVE_STATUS_VI: Record<string, string> = { SUBMITTED: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối', CANCELLED: 'Đã huỷ' };
export const ATT_VI: Record<string, string> = { PRESENT: 'Đi làm', ABSENT: 'Vắng', LEAVE: 'Nghỉ phép', OFF: 'Nghỉ tuần' };
export const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** Ngày theo giờ Việt Nam */
export const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
export const addDaysIso = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
/** Thứ hai của tuần chứa ngày d */
export const mondayOf = (d: string) => addDaysIso(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

export const TRAINING_KIND_VI: Record<string, string> = { INTERNAL: 'Nội bộ', EXTERNAL: 'Bên ngoài', CERTIFICATE: 'Chứng chỉ bắt buộc' };
export const TRAINING_RESULT_VI: Record<string, string> = { PASS: 'Đạt', FAIL: 'Không đạt', ATTENDED: 'Đã tham dự' };
