/** Trạng thái ngoại lệ một nhà cung cấp (Phase 115). Tệp thường để trang máy chủ đọc được. */
const SS_VI: Record<string, string> = { PENDING: 'Chờ quản trị duyệt', APPROVED: 'Đã duyệt, chưa dùng', REJECTED: 'Từ chối', USED: 'Đã dùng cho đơn' };
export const soleSourceLabel = (s: string) => SS_VI[s] ?? s;
