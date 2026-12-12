/**
 * Phase 51: quy trình chuẩn (SOP) cần chứng chỉ trước khi thao tác. Bật bằng SOP_CERT_ENFORCE (danh sách mã hoặc "all");
 * để trống thì chỉ ghi nhận chứng chỉ, không chặn (tránh khoá người đang làm khi mới triển khai).
 */
export const SOP_CODES = {
  SOP_NIGHT_AUDIT: 'Kiểm toán đêm (Night Audit)',
  SOP_CASHIER: 'Thu ngân: hoàn tiền mặt cho khách',
  SOP_RATE_OVERRIDE: 'Duyệt giá dưới giá sàn',
} as const;
export type SopCode = keyof typeof SOP_CODES;
export const sopLabel = (c: string) => (SOP_CODES as Record<string, string>)[c] ?? c;
