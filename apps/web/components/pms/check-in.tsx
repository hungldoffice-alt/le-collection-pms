'use client';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { RoomStatusBadge } from '@/components/pms/status';
import { checkIn } from '@/app/reservations/actions';

export type ArrivalRoom = { number: string; hkStatus: string; ready: boolean };
const BLOCKED = ['OUT_OF_ORDER', 'OUT_OF_SERVICE'];
/** Đầu câu lỗi CHECKIN_ID_MISSING của API */
const MISSING_ID = 'Thiếu số giấy tờ của:';

/**
 * Nhận phòng chỉ khi phòng đã sạch (Sạch / Đã kiểm tra).
 * Phòng chưa sạch: lễ tân thấy nút bị khoá kèm lý do; quản lý ca (quyền FO.CHECKIN.DIRTY) được cho nhận nhưng phải ghi lý do.
 */
export function useCheckIn() {
  const ask = useConfirm();
  const can = useCan();
  return {
    state(rooms: ArrivalRoom[]) {
      const notReady = rooms.filter((r) => !r.ready);
      const blocked = notReady.some((r) => BLOCKED.includes(r.hkStatus));
      const override = notReady.length > 0 && !blocked && can('FO.CHECKIN.DIRTY');
      return { ready: notReady.length === 0, notReady, blocked, override };
    },
    /** Hỏi lại rồi gọi API. Trả null khi người dùng bỏ qua. */
    async run(id: string, subject: string, rooms: ArrivalRoom[]) {
      const notReady = rooms.filter((r) => !r.ready);
      let dirtyReason: string | undefined;
      if (!notReady.length) {
        if (!(await ask({ action: 'fo.checkin', subject }))) return null;
      } else {
        const ok = await ask({
          action: 'fo.checkin_dirty',
          subject,
          details: [<span key="r" className="flex flex-wrap items-center gap-2">Phòng chưa sạch: {notReady.map((r) => <span key={r.number} className="inline-flex items-center gap-1 tabular-nums">{r.number} <RoomStatusBadge status={r.hkStatus} /></span>)}</span>, 'Chỉ dùng khi khách đồng ý vào phòng ngay (khách VIP đến sớm…). Báo buồng phòng dọn gấp. Thao tác được ghi nhật ký kiểm soát.'],
          confirmLabel: 'Vẫn nhận phòng',
        });
        if (!ok) return null;
        dirtyReason = ok.reason;
      }
      const res = await checkIn(id, dirtyReason);
      // Rà giao diện 13/12: khách chính hoặc người ở cùng thiếu số giấy tờ (CHECKIN_ID_GUARD=on). Quản lý ca được cho nhận kèm lý do.
      if (!res.error?.startsWith(MISSING_ID) || !can('FO.CHECKIN.DIRTY')) return res;
      const ok = await ask({
        action: 'fo.checkin_missing_id',
        subject,
        details: [res.error, 'Chỉ dùng khi khách đã xuất trình giấy tờ nhưng chưa nhập kịp. Nhập bổ sung ở mục Người ở ngay sau khi nhận phòng để khai báo lưu trú đúng hạn.'],
        confirmLabel: 'Vẫn nhận phòng',
      });
      return ok ? checkIn(id, dirtyReason, ok.reason) : null;
    },
  };
}

/** Dòng nhắc trạng thái phòng khi chưa sẵn sàng */
export function RoomReadiness({ rooms }: { rooms: ArrivalRoom[] }) {
  const notReady = rooms.filter((r) => !r.ready);
  if (!notReady.length) return <span className="text-xs text-success">Phòng đã sạch</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs text-destructive">
      Chưa sạch: {notReady.map((r) => <span key={r.number} className="inline-flex items-center gap-1 tabular-nums">{r.number}<RoomStatusBadge status={r.hkStatus} /></span>)}
    </span>
  );
}
