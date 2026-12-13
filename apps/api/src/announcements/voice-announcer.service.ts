import { Injectable, Logger } from '@nestjs/common';
import { AnnouncementKind, AnnouncementStatus, ReservationStatus, WorkOrderKind, type AnnouncementDepartment } from '@lc/db';
import { ANNOUNCE_TTL_MINUTES, fromDbDate, guestRequestDepartment, nightsBetween, voiceAutoText, type VoiceAutoType, type VoiceVars } from '@lc/shared';
import { vndWords } from '../einvoice/words';
import { PrismaService } from '../prisma/prisma.service';
import { AnnouncementsService } from './announcements.service';

/**
 * Đọc tự động việc mới ra loa của bộ phận (mỗi loại bật / tắt riêng theo cơ sở, mặc định tắt):
 * phòng vừa trả cần dọn, khách gửi yêu cầu từ QR trong phòng, bếp có món mới, đặt phòng mới qua web,
 * nhận chuyển khoản, báo hỏng cho kỹ thuật. Câu đọc không có tên khách; chỉ phát ở loa khu nhân viên.
 * Mọi hàm ở đây không bao giờ ném lỗi ra nghiệp vụ gọi nó (gọi sau khi giao dịch đã lưu, kiểu "void this.voice?.x()").
 */
@Injectable()
export class VoiceAnnouncer {
  private readonly log = new Logger('VoiceAnnouncer');

  constructor(
    private readonly prisma: PrismaService,
    private readonly announcements: AnnouncementsService,
  ) {}

  /** Tạo và phát một thông báo tự động nếu loại đó đang bật và có loa nhận; trả id thông báo hoặc null */
  async auto<T extends VoiceAutoType>(propertyId: string, type: T, department: AnnouncementDepartment, vars: VoiceVars[T], urgent = false): Promise<string | null> {
    try {
      const rule = await this.prisma.voiceAutoRule.findUnique({ where: { propertyId_type: { propertyId, type } } });
      if (!rule?.enabled) return null;
      if (!(await this.announcements.targetsFor(propertyId, department, false))) return null;
      const text = voiceAutoText(type, vars);
      if (!text) return null;
      const now = new Date();
      const a = await this.prisma.announcement.create({
        data: { propertyId, kind: AnnouncementKind.AUTO, autoType: type, department, text, publicText: null, urgent, repeatCount: 1, status: AnnouncementStatus.SENT, sentAt: now, expiresAt: new Date(now.getTime() + ANNOUNCE_TTL_MINUTES * 60_000) },
      });
      await this.announcements.dispatch(a);
      return a.id;
    } catch (e) {
      this.log.warn(`Không phát được thông báo tự động ${type} tại ${propertyId}: ${(e as Error).message}`);
      return null;
    }
  }

  /** Trả phòng xong: báo buồng phòng dọn; phòng có khách nhận hôm nay thì báo dọn gấp */
  async checkoutClean(propertyId: string, roomNumbers: string[]) {
    try {
      if (!roomNumbers.length) return null;
      const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
      if (!p) return null;
      const arrivals = await this.prisma.reservationRoom.findMany({
        where: { room: { propertyId, number: { in: roomNumbers } }, reservation: { checkIn: p.businessDate, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.TENTATIVE] } } },
        select: { room: { select: { number: true } } },
      });
      const arrivingToday = [...new Set(arrivals.map((a) => a.room.number))];
      return this.auto(propertyId, 'HK_CHECKOUT_CLEAN', 'HOUSEKEEPING', { rooms: roomNumbers, arrivingToday }, arrivingToday.length > 0);
    } catch (e) {
      this.log.warn((e as Error).message);
      return null;
    }
  }

  /** Khách gửi yêu cầu qua QR trong phòng: đọc số phòng và loại yêu cầu (không đọc lời nhắn khách tự gõ) */
  async guestRequest(e: { propertyId: string; kind: string; room: string; label: string; preferredTime?: string | null }) {
    const dept = guestRequestDepartment(e.kind);
    if (!dept) return null;
    return this.auto(e.propertyId, 'GUEST_REQUEST', dept, { room: e.room, label: e.label, preferredTime: e.preferredTime ?? null });
  }

  /** Phiếu bếp mới: bàn (hoặc số phiếu) và các món, không đọc tên khách */
  async kitchenTicket(propertyId: string, t: { table?: string | null; number?: string | number | null; course?: number | null; items: { name: string; quantity: number }[] }) {
    return this.auto(propertyId, 'KITCHEN_NEW_ORDER', 'KITCHEN', { table: t.table ?? null, checkNumber: t.number ?? null, course: t.course ?? null, items: t.items.map((i) => ({ name: i.name, quantity: i.quantity })) });
  }

  /** Khách xác nhận đặt phòng trên trang đặt phòng trực tuyến */
  async webBooking(reservationId: string) {
    try {
      const r = await this.prisma.reservation.findUnique({ where: { id: reservationId }, select: { propertyId: true, checkIn: true, checkOut: true, rooms: { select: { room: { select: { roomType: { select: { name: true } } } } } } } });
      if (!r) return null;
      const checkIn = fromDbDate(r.checkIn);
      return this.auto(r.propertyId, 'FO_WEB_BOOKING', 'FRONT_OFFICE', { checkIn, nights: nightsBetween(checkIn, fromDbDate(r.checkOut)).length, rooms: r.rooms.length, roomType: r.rooms[0]?.room.roomType.name ?? null });
    } catch (e) {
      this.log.warn((e as Error).message);
      return null;
    }
  }

  /** Ngân hàng báo tiền về khớp mã QR: đọc số tiền bằng chữ và số phòng (chỉ loa khu nhân viên) */
  async transferReceived(p: { propertyId: string; folioId: string; amount: bigint | number | string; match?: string | null }) {
    try {
      const f = await this.prisma.folio.findUnique({ where: { id: p.folioId }, select: { reservation: { select: { rooms: { select: { room: { select: { number: true } } } } } } } });
      const rooms = f?.reservation?.rooms.map((x) => x.room.number) ?? [];
      const words = vndWords(String(p.amount));
      return this.auto(p.propertyId, 'FO_TRANSFER_RECEIVED', 'FRONT_OFFICE', { amountWords: words.charAt(0).toLowerCase() + words.slice(1), rooms, match: p.match ?? null });
    } catch (e) {
      this.log.warn((e as Error).message);
      return null;
    }
  }

  /** Phiếu báo hỏng (sửa chữa) mới cho kỹ thuật */
  async workOrder(w: { propertyId: string; kind: string; title: string; assetId: string | null }) {
    try {
      if (w.kind !== WorkOrderKind.CORRECTIVE) return null;
      const a = w.assetId ? await this.prisma.asset.findUnique({ where: { id: w.assetId }, select: { name: true, location: true, room: { select: { number: true } } } }) : null;
      const location = a?.room ? `phòng ${a.room.number}` : (a?.location ?? null);
      return this.auto(w.propertyId, 'ENG_FAULT', 'ENGINEERING', { title: w.title, asset: a?.name ?? null, location });
    } catch (e) {
      this.log.warn((e as Error).message);
      return null;
    }
  }
}
