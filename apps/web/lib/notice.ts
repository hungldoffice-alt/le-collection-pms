import { noticeDetail } from '@lc/shared';

export { noticeDay as dayOf, noticeDept as deptVi, noticeFor as forWho, noticeMethod as methodVi, noticeMonth as monthOf, noticeSpan as span, noticeTag as tag, noticeTime as timeOf } from '@lc/shared';

/**
 * Câu báo riêng cho một thao tác, server action trả kèm kết quả: { data, notice }.
 * FeedbackProvider đọc notice để hiện "Đã nhận phòng 101 cho khách Nguyễn Văn A" thay cho câu chung "Đã lưu".
 * undo: thao tác đảo được thì toast có nút Hoàn tác (key tra trong components/pms/undo-registry.ts).
 * Không import gì từ server để dùng được ở cả hai phía.
 */
export type UndoKey = 'undoCheckOut' | 'reinstate' | 'hkStatus' | 'ticketReopen';
export type Notice = {
  text: string;
  detail?: string;
  /** warning: đã lưu nhưng cần chú ý (vd folio còn nợ) */
  tone?: 'success' | 'warning';
  undo?: { key: UndoKey; args: string[]; perm?: string; label?: string };
};

export const vnd = (v: unknown) => {
  if (v == null || v === '') return '';
  try { return `${BigInt(String(v).split('.')[0]).toLocaleString('vi-VN')} đ`; } catch { return String(v); }
};

export const HK_VI: Record<string, string> = { DIRTY: 'Bẩn', CLEANING: 'Đang dọn', CLEAN: 'Sạch', INSPECTED: 'Đã kiểm', OUT_OF_ORDER: 'Hỏng', OUT_OF_SERVICE: 'Tạm ngưng' };

export const EVENT_VI: Record<string, string> = { INQUIRY: 'Mới hỏi', TENTATIVE: 'Giữ chỗ', DEFINITE: 'Đã chốt', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã huỷ', LOST: 'Không chốt được' };
export const TRANSFER_VI: Record<string, string> = { REQUESTED: 'Chưa xếp xe', ASSIGNED: 'Đã xếp xe', DONE: 'Hoàn tất', CANCELLED: 'Đã huỷ', NO_SHOW: 'Khách không đến' };

type DataOf<R> = R extends { data?: infer D } ? D : undefined;
type Made = string | [text: string, detail?: string] | Notice | undefined;

/**
 * Gắn câu báo cụ thể vào kết quả server action: `withNotice(run(...), (d) => ['Đã duyệt đơn' + tag(d), `Lý do: ${reason}`])`.
 * Thao tác lỗi thì không gắn. Câu báo hỏng (thiếu trường) thì bỏ qua, không ảnh hưởng thao tác đã ghi xong.
 */
export async function withNotice<R extends { error?: string }>(result: Promise<R>, make: (data: DataOf<R>, result: R) => Made | Promise<Made>): Promise<R & { notice?: Notice }> {
  const r = await result;
  if (r.error) return r;
  try {
    const m = await make((r as { data?: unknown }).data as DataOf<R>, r);
    if (!m) return r;
    const n: Notice = typeof m === 'string' ? { text: m } : Array.isArray(m) ? { text: m[0], detail: m[1] } : m;
    return { ...r, notice: { ...n, text: n.text.replace(/\s+/g, ' ').trim(), detail: noticeDetail(n.detail) } };
  } catch {
    return r;
  }
}

/** Phần sau của câu máy chủ đã soạn sẵn (`message`), để nối vào câu báo: after('Đã lập phiếu LD-01', 'Đã lập phiếu') → " LD-01" */
export const after = (message: string | undefined, prefix?: string) => (!message ? '' : prefix ? (message.startsWith(prefix) ? message.slice(prefix.length) : '') : `: ${message}`);
