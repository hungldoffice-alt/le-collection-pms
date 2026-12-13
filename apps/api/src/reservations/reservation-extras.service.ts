import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioStatus, ReservationStatus } from '@lc/db';
import { IsoDate, fromDbDate, nightsBetween, toDbDate, hasRooms } from '@lc/shared';
import { randomBytes } from 'crypto';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService, lockFoliosTx } from '../folio/folio.service';
import { PrismaService } from '../prisma/prisma.service';
import { AddSharerDto, ConfirmWaitlistDto, CopyReservationDto, ExtraBedDto, WaitlistDto } from './dto';
import { InventoryService } from './inventory.service';
import { ReservationsService } from './reservations.service';
import { resolveGuestTx } from '../guests/identity';
import { lockBlockedRoomIds } from '../smart-lock/lock-health';

const SHORT: Record<string, string> = { LE_BOUTIQUE: 'BTQ', LE_GARDEN: 'GDN', LE_LODGE: 'LDG', LE_JARDIN: 'JRD', LE_HARMONY: 'HMN' };

/**
 * Nghiệp vụ đặt phòng bổ sung theo quy trình lễ tân Smile:
 * danh sách chờ, giường phụ, khôi phục đặt phòng đã huỷ, nhân bản, khách ở chung phòng (share) có folio riêng.
 */
@Injectable()
export class ReservationExtrasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly folio: FolioService,
    private readonly reservations: ReservationsService,
  ) {}

  /** Phòng trống MỌI đêm trong khoảng của một hạng phòng (đọc ngoài transaction; hold() kiểm tra lại khi giữ).
   *  Bỏ phòng có khoá cửa đang mất kết nối chưa xử lý: hệ thống không tự xếp khách vào (Phase 151). */
  private async freeRooms(propertyId: string, roomTypeId: string, from: IsoDate, to: IsoDate) {
    const [g, blocked] = await Promise.all([this.inventory.grid(propertyId, from, to), lockBlockedRoomIds(this.prisma, propertyId)]);
    return g.rooms.filter((r) => r.roomType.id === roomTypeId && !blocked.has(r.id) && r.nights.every((n) => n.state === 'FREE')).map((r) => r.id);
  }

  /** Đưa khách vào danh sách chờ: không giữ phòng, không tạo folio. */
  async addWaitlist(dto: WaitlistDto, actor?: string) {
    nightsBetween(dto.checkIn, dto.checkOut);
    const prop = await this.prisma.property.findUnique({ where: { id: dto.propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở ' + dto.propertyId);
    if (!hasRooms(prop.kind)) throw new BadRequestException('Cơ sở này không có phòng lưu trú');
    if (dto.checkIn < fromDbDate(prop.businessDate)) throw new BadRequestException('Ngày đến trước ngày kinh doanh hiện tại của cơ sở');
    const type = await this.prisma.roomType.findFirst({ where: { id: dto.roomTypeId, propertyId: prop.id } });
    if (!type) throw new NotFoundException('Hạng phòng không thuộc cơ sở này');
    const channel = dto.channel ?? 'DIRECT';
    const segment = dto.segment ?? (await this.prisma.bookingSource.findUnique({ where: { propertyId_name: { propertyId: prop.id, name: channel } }, select: { defaultSegment: true } }))?.defaultSegment ?? undefined;
    return this.prisma.$transaction(async (tx) => {
      const guest = await resolveGuestTx(tx, dto.guest, actor, this.audit);
      const res = await tx.reservation.create({
        data: {
          code: `${SHORT[prop.id] ?? 'LC'}-${randomBytes(4).toString('hex').toUpperCase()}`,
          propertyId: prop.id, guestId: guest.id, status: ReservationStatus.WAITLIST, channel, segment,
          checkIn: toDbDate(dto.checkIn), checkOut: toDbDate(dto.checkOut), adults: dto.adults ?? 2, children: dto.children ?? 0,
          note: dto.note, specialRequest: dto.specialRequest, waitlistRoomTypeId: type.id, waitlistRooms: dto.rooms ?? 1, createdBy: actor,
        },
      });
      await this.audit.log(tx, { actor, propertyId: prop.id, action: 'reservation.waitlist', entity: 'reservation', entityId: res.id, after: { code: res.code, roomType: type.code, rooms: dto.rooms ?? 1, checkIn: dto.checkIn, checkOut: dto.checkOut } });
      return res;
    });
  }

  /** Danh sách chờ của cơ sở, kèm số phòng trống hiện có của hạng phòng muốn đặt. */
  async waitlist(propertyId: string) {
    const rows = await this.prisma.reservation.findMany({
      where: { propertyId, status: ReservationStatus.WAITLIST },
      orderBy: [{ checkIn: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, code: true, checkIn: true, checkOut: true, adults: true, children: true, channel: true, note: true, waitlistRoomTypeId: true, waitlistRooms: true, createdAt: true, guest: { select: { fullName: true } } },
    });
    const types = new Map((await this.prisma.roomType.findMany({ where: { propertyId }, select: { id: true, code: true, name: true } })).map((t) => [t.id, t]));
    const out = [];
    for (const r of rows) {
      const ci = fromDbDate(r.checkIn);
      const co = fromDbDate(r.checkOut);
      const free = r.waitlistRoomTypeId ? (await this.freeRooms(propertyId, r.waitlistRoomTypeId, ci, co)).length : 0;
      out.push({
        id: r.id, code: r.code, guest: r.guest.fullName, checkIn: ci, checkOut: co, adults: r.adults, children: r.children, channel: r.channel, note: r.note,
        roomType: r.waitlistRoomTypeId ? types.get(r.waitlistRoomTypeId) ?? null : null, rooms: r.waitlistRooms ?? 1,
        available: free, canConfirm: free >= (r.waitlistRooms ?? 1), createdAt: r.createdAt.toISOString(),
      });
    }
    return out;
  }

  /** Xác nhận từ danh sách chờ: giữ phòng (chọn tay hoặc tự chọn cùng hạng), tạo folio, chuyển CONFIRMED. */
  async confirmWaitlist(id: string, dto: ConfirmWaitlistDto, actor?: string) {
    const res = await this.prisma.reservation.findUnique({ where: { id } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    // Danh sách chờ, hoặc đặt phòng bán vượt (đã xác nhận, chưa xếp phòng): xếp phòng giống nhau
    const isOverbook = res.status === ReservationStatus.CONFIRMED && res.overbooked;
    if (res.status !== ReservationStatus.WAITLIST && !isOverbook) throw new ConflictException('Đặt phòng không ở danh sách chờ');
    const ci = fromDbDate(res.checkIn);
    const co = fromDbDate(res.checkOut);
    const need = res.waitlistRooms ?? 1;
    let roomIds = dto.roomIds;
    if (!roomIds?.length) {
      if (!res.waitlistRoomTypeId) throw new BadRequestException('Chọn phòng để xác nhận');
      const free = await this.freeRooms(res.propertyId, res.waitlistRoomTypeId, ci, co);
      if (free.length < need) throw new ConflictException(`Chưa đủ phòng trống: cần ${need}, còn ${free.length}`);
      roomIds = free.slice(0, need);
    }
    if (new Set(roomIds).size !== roomIds.length) throw new BadRequestException('Một phòng được chọn hai lần');
    const ids = roomIds;
    return this.prisma.serializable(async (tx) => {
      const prop = await lockPropertyShared(tx, res.propertyId);
      await this.inventory.lockRooms(tx, ids);
      const cur = await tx.reservation.findUniqueOrThrow({ where: { id } });
      if (isOverbook ? !(cur.status === ReservationStatus.CONFIRMED && cur.overbooked) : cur.status !== ReservationStatus.WAITLIST) throw new ConflictException(isOverbook ? 'Đặt phòng bán vượt đã được xếp phòng hoặc đã chuyển' : 'Đặt phòng không ở danh sách chờ');
      if (ci < fromDbDate(prop.businessDate)) throw new ConflictException('Ngày đến đã qua; đổi ngày trước khi xác nhận');
      for (const roomId of ids) {
        const room = await tx.room.findFirst({ where: { id: roomId, propertyId: res.propertyId, isActive: true }, include: { roomType: true } });
        if (!room) throw new NotFoundException('Không tìm thấy phòng trong cơ sở này');
        if (!room.roomType.isSellable) throw new BadRequestException(`Phòng ${room.number} thuộc loại Nội bộ, chỉ dành cho đặt phòng Nội bộ / Khách mời`);
        const rr = await tx.reservationRoom.create({ data: { reservationId: id, roomId, ratePerNight: dto.ratePerNight !== undefined ? BigInt(dto.ratePerNight) : (cur.overbookRate ?? room.roomType.baseRate) } });
        await this.inventory.hold(tx, { propertyId: res.propertyId, roomId, reservationRoomId: rr.id, checkIn: ci, checkOut: co });
      }
      if (!(await tx.folio.findFirst({ where: { reservationId: id } }))) await tx.folio.create({ data: { propertyId: res.propertyId, reservationId: id, label: 'Khách' } });
      const out = await tx.reservation.update({ where: { id }, data: { status: ReservationStatus.CONFIRMED, overbooked: false } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: isOverbook ? 'reservation.overbook_assign' : 'reservation.waitlist_confirm', entity: 'reservation', entityId: id, before: { status: res.status, overbooked: res.overbooked }, after: { status: out.status, rooms: ids.length } });
      return out;
    });
  }

  /** Đặt số giường phụ và phụ thu cho một phòng. Night Audit ghi phụ thu mỗi đêm vào folio (bộ phận EXTRA_BED). */
  async setExtraBed(id: string, dto: ExtraBedDto, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: { include: { room: { include: { roomType: true } } } } } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      const editable: ReservationStatus[] = [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN];
      if (!editable.includes(res.status)) throw new ConflictException('Đặt phòng không còn sửa được');
      const rr = res.rooms.find((x) => x.id === dto.reservationRoomId);
      if (!rr) throw new NotFoundException('Dòng phòng không thuộc đặt phòng này');
      const rate = dto.extraBeds ? (dto.extraBedRate !== undefined ? BigInt(dto.extraBedRate) : rr.extraBedRate || rr.room.roomType.extraBedRate) : 0n;
      const out = await tx.reservationRoom.update({ where: { id: rr.id }, data: { extraBeds: dto.extraBeds, extraBedRate: rate } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.extra_bed', entity: 'reservation', entityId: id, before: { room: rr.room.number, extraBeds: rr.extraBeds, extraBedRate: rr.extraBedRate.toString() }, after: { extraBeds: out.extraBeds, extraBedRate: out.extraBedRate.toString() } });
      return { id: out.id, extraBeds: out.extraBeds, extraBedRate: out.extraBedRate.toString() };
    });
  }

  /**
   * Khôi phục đặt phòng đã huỷ: giữ lại đúng các phòng cũ cho các đêm cũ. Phòng nào đã bị đặt thì báo lỗi
   * (đổi phòng sau khi khôi phục không được vì chưa giữ đêm nào; lễ tân tạo đặt phòng mới hoặc nhân bản).
   * Đặt phòng ở danh sách chờ khi huỷ thì quay lại danh sách chờ.
   */
  async reinstate(id: string, actor?: string) {
    return this.prisma.serializable(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: true } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      const prop = await lockPropertyShared(tx, res.propertyId);
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      if (res.status !== ReservationStatus.CANCELLED) throw new ConflictException('Chỉ khôi phục được đặt phòng đã huỷ');
      const ci = fromDbDate(res.checkIn);
      const co = fromDbDate(res.checkOut);
      if (ci < fromDbDate(prop.businessDate)) throw new ConflictException('Ngày đến đã qua, không khôi phục được; dùng Nhân bản sang ngày mới');
      const status = res.rooms.length ? ReservationStatus.CONFIRMED : res.waitlistRoomTypeId ? ReservationStatus.WAITLIST : ReservationStatus.CONFIRMED;
      for (const rr of res.rooms) await this.inventory.hold(tx, { propertyId: res.propertyId, roomId: rr.roomId, reservationRoomId: rr.id, checkIn: ci, checkOut: co });
      const out = await tx.reservation.update({ where: { id }, data: { status, overbooked: false, cancelReason: null, cancelNo: null, cancelledAt: null, cancelledBy: null, holdExpiresAt: null } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.reinstate', entity: 'reservation', entityId: id, before: { status: res.status, cancelNo: res.cancelNo, reason: res.cancelReason }, after: { status } });
      return out;
    });
  }

  /**
   * Nhân bản sang ngày khác: cùng khách, cùng hạng phòng (ưu tiên đúng phòng cũ nếu trống), giá, giường phụ, nguồn, phân khúc.
   * Không chép hợp đồng đại lý (giá hợp đồng và allotment phải đặt lại qua Kinh doanh).
   */
  async copy(id: string, dto: CopyReservationDto, actor?: string) {
    nightsBetween(dto.checkIn, dto.checkOut);
    const src = await this.prisma.reservation.findUnique({ where: { id }, include: { guest: true, rooms: { include: { room: { select: { id: true, roomTypeId: true } } } } } });
    if (!src) throw new NotFoundException('Không có đặt phòng');
    if (src.status === ReservationStatus.WAITLIST) throw new ConflictException('Đặt phòng ở danh sách chờ chưa có phòng để nhân bản');
    if (src.guest.anonymizedAt) throw new ConflictException('Hồ sơ khách đã ẩn danh');
    const [g, blocked] = await Promise.all([this.inventory.grid(src.propertyId, dto.checkIn, dto.checkOut), lockBlockedRoomIds(this.prisma, src.propertyId)]);
    const free = new Set(g.rooms.filter((r) => !blocked.has(r.id) && r.nights.every((n) => n.state === 'FREE')).map((r) => r.id));
    const typeOf = new Map(g.rooms.map((r) => [r.id, r.roomType.id]));
    const lines: { roomId: string; ratePerNight: string; extraBeds: number; extraBedRate: string }[] = [];
    for (const rr of src.rooms) {
      let roomId: string | undefined = free.has(rr.roomId) ? rr.roomId : undefined;
      roomId ??= [...free].find((x) => typeOf.get(x) === rr.room.roomTypeId);
      if (!roomId) throw new ConflictException('Không còn phòng trống cùng hạng cho ngày mới');
      free.delete(roomId);
      lines.push({ roomId, ratePerNight: rr.ratePerNight.toString(), extraBeds: rr.extraBeds, extraBedRate: rr.extraBedRate.toString() });
    }
    return this.prisma.serializable((tx) => this.reservations.createTx(
      tx,
      {
        propertyId: src.propertyId,
        guest: { fullName: src.guest.fullName },
        checkIn: dto.checkIn, checkOut: dto.checkOut, rooms: lines,
        channel: src.channel, segment: src.segment ?? undefined, adults: src.adults, children: src.children,
        specialRequest: src.specialRequest ?? undefined, note: src.note ?? undefined, pickup: src.pickup, dropoff: src.dropoff,
      },
      { actor, guestId: src.guestId, copiedFromId: src.id, agentId: src.contractId ? undefined : src.agentId ?? undefined },
    ));
  }

  /** Thêm khách ở chung phòng; ownFolio (mặc định có) tạo folio riêng mang tên khách đó. */
  async addSharer(id: string, dto: AddSharerDto, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: true } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      const ok: ReservationStatus[] = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN];
      if (!ok.includes(res.status)) throw new ConflictException('Chỉ thêm khách ở chung cho đặt phòng đã xác nhận hoặc đang ở');
      if (dto.roomId && !res.rooms.some((r) => r.roomId === dto.roomId)) throw new BadRequestException('Phòng không thuộc đặt phòng này');
      const roomId = dto.roomId ?? res.rooms[0]?.roomId ?? null;
      const folio = dto.ownFolio === false ? null : await tx.folio.create({ data: { propertyId: res.propertyId, reservationId: id, label: dto.fullName } });
      const occ = await tx.stayOccupant.create({ data: { reservationId: id, roomId, isPrimary: false, fullName: dto.fullName, nationality: (dto.nationality ?? 'VN').toUpperCase(), folioId: folio?.id } });
      await tx.reservation.update({ where: { id }, data: { adults: { increment: 1 } } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.share_add', entity: 'reservation', entityId: id, after: { occupantId: occ.id, ownFolio: !!folio }, sensitive: true });
      return { id: occ.id, fullName: occ.fullName, folioId: folio?.id ?? null };
    });
  }

  /** Tách khách ở chung (trả phòng trước): folio riêng phải hết số dư, đóng folio, ghi giờ rời đi. */
  async breakShare(id: string, occupantId: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const occ = await tx.stayOccupant.findUnique({ where: { id: occupantId }, include: { reservation: true } });
      if (!occ || occ.reservationId !== id) throw new NotFoundException('Không có khách ở chung này');
      if (occ.isPrimary) throw new BadRequestException('Khách chính trả phòng bằng nút Trả phòng');
      if (occ.leftAt) throw new ConflictException('Khách đã tách trước đó');
      if (occ.folioId) {
        await lockFoliosTx(tx, [occ.folioId]);
        const bal = await this.folio.balanceTx(tx, occ.folioId);
        if (bal !== 0n) throw new ConflictException(`Folio của khách còn số dư ${bal} VND`);
        await tx.folio.update({ where: { id: occ.folioId }, data: { status: FolioStatus.CLOSED, closedAt: new Date() } });
      }
      await tx.stayOccupant.update({ where: { id: occupantId }, data: { leftAt: new Date() } });
      if (occ.reservation.adults > 1) await tx.reservation.update({ where: { id }, data: { adults: { decrement: 1 } } });
      await this.audit.log(tx, { actor, propertyId: occ.reservation.propertyId, action: 'reservation.share_break', entity: 'reservation', entityId: id, after: { occupantId }, sensitive: true });
      return { id: occupantId, leftAt: new Date().toISOString() };
    });
  }
}
