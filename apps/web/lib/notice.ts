/**
 * Câu báo riêng cho một thao tác, server action trả kèm kết quả: { data, notice }.
 * FeedbackProvider đọc notice để hiện "Đã nhận phòng 101 cho khách Nguyễn Văn A" thay cho câu chung "Đã lưu".
 * undo: thao tác đảo được thì toast có nút Hoàn tác (key tra trong components/pms/undo-registry.ts).
 * Không import gì từ server để dùng được ở cả hai phía.
 */
export type UndoKey = 'undoCheckOut' | 'reinstate' | 'hkStatus';
export type Notice = {
  text: string;
  detail?: string;
  /** warning: đã lưu nhưng cần chú ý (vd folio còn nợ) */
  tone?: 'success' | 'warning';
  undo?: { key: UndoKey; args: string[]; perm?: string; label?: string };
};

export const vnd = (v: string | number | bigint | null | undefined) => {
  if (v == null || v === '') return '';
  try { return `${BigInt(String(v).split('.')[0]).toLocaleString('vi-VN')} đ`; } catch { return String(v); }
};

export const HK_VI: Record<string, string> = { DIRTY: 'Bẩn', CLEANING: 'Đang dọn', CLEAN: 'Sạch', INSPECTED: 'Đã kiểm', OUT_OF_ORDER: 'Hỏng', OUT_OF_SERVICE: 'Tạm ngưng' };
