import { Badge, type BadgeProps } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** Trạng thái phòng (buồng phòng, lịch phòng): màu cố định, luôn kèm chữ, không chỉ dựa vào màu. */
export const ROOM_STATUS: Record<string, { label: string; className: string }> = {
  CLEAN: { label: 'Sạch', className: 'bg-room-clean/10 text-room-clean ring-room-clean/30' },
  INSPECTED: { label: 'Đã kiểm', className: 'bg-room-inspected/10 text-room-inspected ring-room-inspected/30' },
  CLEANING: { label: 'Đang dọn', className: 'bg-warning/10 text-warning ring-warning/30' },
  DIRTY: { label: 'Bẩn', className: 'bg-room-dirty/10 text-room-dirty ring-room-dirty/30' },
  OCCUPIED: { label: 'Có khách', className: 'bg-room-occupied/10 text-room-occupied ring-room-occupied/30' },
  OOO: { label: 'Hỏng (OOO)', className: 'bg-room-ooo/10 text-room-ooo ring-room-ooo/30' },
  OOS: { label: 'Tạm ngưng (OOS)', className: 'bg-room-oos/10 text-room-oos ring-room-oos/30' },
};
/** Mã buồng phòng của API (HkStatus) khác khoá ở trên: không ánh xạ thì nhãn hiện nguyên mã tiếng Anh. */
const HK_KEY: Record<string, string> = { OUT_OF_ORDER: 'OOO', OUT_OF_SERVICE: 'OOS' };
export function RoomStatusBadge({ status, className }: { status: string; className?: string }) {
  const s = ROOM_STATUS[HK_KEY[status] ?? status] ?? { label: status, className: 'bg-muted text-muted-foreground ring-border' };
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', s.className, className)}>{s.label}</span>;
}

/** Trạng thái đặt phòng, folio, chứng từ: ánh xạ về biến thể Badge có nghĩa. */
const STATUS: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  CONFIRMED: { label: 'Đã xác nhận', variant: 'info' },
  TENTATIVE: { label: 'Chờ xác nhận', variant: 'warning' },
  WAITLIST: { label: 'Danh sách chờ', variant: 'secondary' },
  HOLD: { label: 'Đang giữ', variant: 'warning' },
  CHECKED_IN: { label: 'Đang ở', variant: 'success' },
  CHECKED_OUT: { label: 'Đã trả phòng', variant: 'secondary' },
  CANCELLED: { label: 'Đã huỷ', variant: 'destructive' },
  NO_SHOW: { label: 'Không đến', variant: 'destructive' },
  OPEN: { label: 'Đang mở', variant: 'info' },
  CLOSED: { label: 'Đã đóng', variant: 'secondary' },
  POSTED: { label: 'Đã ghi sổ', variant: 'success' },
  FILED: { label: 'Đã chốt', variant: 'success' },
  REVOKED: { label: 'Đã huỷ chốt', variant: 'warning' },
  PAID: { label: 'Đã thu', variant: 'success' },
  UNPAID: { label: 'Chưa thu', variant: 'warning' },
  OVERDUE: { label: 'Quá hạn', variant: 'destructive' },
  VIP: { label: 'VIP', variant: 'gold' },
  INQUIRY: { label: 'Mới hỏi', variant: 'secondary' },
  NEW: { label: 'Mới', variant: 'warning' },
  QUEUED: { label: 'Chờ gửi', variant: 'info' },
  SENT: { label: 'Đã gửi', variant: 'success' },
  FAILED: { label: 'Lỗi', variant: 'destructive' },
  SKIPPED: { label: 'Bỏ qua', variant: 'secondary' },
  ACKNOWLEDGED: { label: 'Đang xử lý', variant: 'info' },
  DONE: { label: 'Xong', variant: 'success' },
  DEFINITE: { label: 'Đã chốt', variant: 'success' },
  COMPLETED: { label: 'Hoàn tất', variant: 'info' },
  LOST: { label: 'Không chốt được', variant: 'outline' },
  SUBMITTED: { label: 'Chờ duyệt', variant: 'warning' },
  BUDGET_OVERRIDE_REQUIRED: { label: 'Vượt ngân sách, chờ duyệt vượt', variant: 'destructive' },
  APPROVED: { label: 'Đã duyệt', variant: 'info' },
  REJECTED: { label: 'Từ chối', variant: 'destructive' },
  ORDERED: { label: 'Đã lên đơn', variant: 'success' },
  PARTIAL: { label: 'Nhận một phần', variant: 'warning' },
  RECEIVED: { label: 'Đã nhận đủ', variant: 'success' },
};
export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  const s = STATUS[status] ?? { label: status, variant: 'secondary' as const };
  return <Badge variant={s.variant} className={className}>{label ?? s.label}</Badge>;
}
