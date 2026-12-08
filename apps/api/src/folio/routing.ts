import { BillingRoute, EventStatus, FolioStatus } from '@lc/db';
import type { Tx } from '../prisma/prisma.service';

/** Bộ phận tính là "tiền phòng" khi đoàn chọn chỉ chuyển tiền phòng vào folio tổng */
export const ROOM_DEPARTMENTS = ['ROOM', 'EXTRA_BED', 'EARLY_CHECKIN', 'LATE_CHECKOUT'];

export interface RoutedFolio {
  folioId: string;
  /** true khi ghi vào folio tổng của sự kiện thay cho folio của khách */
  routed: boolean;
  /** tiền tố mô tả để thu ngân biết khoản của phòng nào, khách nào trên folio tổng */
  prefix: string;
}

/**
 * Chọn folio nhận một khoản phát sinh của đặt phòng: folio của khách, hoặc folio tổng của sự kiện khi đặt phòng thuộc
 * đoàn đã chốt, folio tổng còn mở và quy tắc chuyển khớp bộ phận. Không khớp thì luôn về folio của khách.
 */
export async function routeFolioTx(tx: Tx, reservationId: string, department: string, guestFolioId: string): Promise<RoutedFolio> {
  const r = await tx.reservation.findUnique({
    where: { id: reservationId },
    select: { billingRoute: true, guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } }, event: { select: { status: true, folio: { select: { id: true, status: true } } } } },
  });
  const guest = { folioId: guestFolioId, routed: false, prefix: '' };
  if (!r || r.billingRoute === BillingRoute.GUEST) return guest;
  if (r.billingRoute === BillingRoute.ROOM && !ROOM_DEPARTMENTS.includes(department)) return guest;
  const f = r.event?.folio;
  if (r.event?.status !== EventStatus.DEFINITE || !f || f.status !== FolioStatus.OPEN) return guest;
  return { folioId: f.id, routed: true, prefix: `P.${r.rooms.map((x) => x.room.number).join(',')} ${r.guest.fullName}: ` };
}
