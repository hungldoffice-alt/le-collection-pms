import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { routeFolioTx } from '../folio/routing';
import { AutomationService } from '../automation/automation.service';
import { HousekeepingStatus, MediaStatus, ReservationStatus, Role, RoomKind, RoomNightKind } from '@lc/db';
import { conciergePreset, DEFAULT_HK_CREDITS, fromDbDate, type RoomFlag, hkQueueCompare, hkTaskType, nightsBetween, toDbDate, type HkTaskTypeCode } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can } from '../auth/auth.types';
import { toAuthUser } from '../auth/auth.guard';
import { FolioService } from '../folio/folio.service';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { SOLD_NIGHT } from '../common/sellable';
import { isUniqueViolation, PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { InventoryService } from '../reservations/inventory.service';
import { MediaService } from '../media/media.service';
import { missingFields } from '../compliance/residence.service';
import { RoomChecksService } from './room-checks';

const S = HousekeepingStatus;

/** Tên món từ mô tả dòng minibar ("[P.101 Khách: ]Minibar phòng 101: Bia Tiger" -> "Bia Tiger") */
export function minibarItemName(description: string): string | null {
  const m = /Minibar phòng [^:]+:\s*(.+)$/.exec(description);
  const name = m?.[1]?.trim();
  return name && name.length >= 2 && name.length <= 120 ? name : null;
}
/** Chuyển trạng thái hợp lệ. OUT_OF_ORDER chỉ vào/ra qua báo hỏng (khoá bán phòng theo ngày). */
const NEXT: Record<HousekeepingStatus, HousekeepingStatus[]> = {
  DIRTY: [S.CLEANING, S.CLEAN, S.OUT_OF_SERVICE],
  CLEANING: [S.CLEAN, S.DIRTY],
  CLEAN: [S.INSPECTED, S.DIRTY, S.OUT_OF_SERVICE],
  INSPECTED: [S.DIRTY, S.OUT_OF_SERVICE],
  OUT_OF_SERVICE: [S.DIRTY],
  OUT_OF_ORDER: [],
};

export type FrontStatus = 'VACANT' | 'OCCUPIED' | 'ARRIVAL' | 'DUE_OUT' | 'DUE_OUT_ARRIVAL' | 'OUT_OF_ORDER';

/**
 * Buồng phòng: bảng phòng theo ngày kinh doanh, phân công, cập nhật trạng thái dọn, báo hỏng.
 * Mọi thay đổi ghi audit_logs và đẩy sự kiện "room.status" tới phòng realtime "property:<id>".
 */
@Injectable()
export class HousekeepingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly rt: RealtimeGateway,
    private readonly folio: FolioService,
    private readonly media: MediaService,
    @Optional() private readonly automation?: AutomationService,
    @Optional() private readonly checks?: RoomChecksService,
  ) {}

  async board(propertyId: string, user: AuthUser, onlyMine = false) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const bd = prop.businessDate;
    const prev = new Date(bd.getTime() - 864e5);
    const rooms = await this.prisma.room.findMany({
      where: { propertyId, isActive: true, kind: { not: RoomKind.WHOLE_VILLA } },
      orderBy: { number: 'asc' },
      select: { id: true, number: true, kind: true, hkStatus: true, turnoverAt: true, deepCleanDueAt: true, roomType: { select: { name: true, code: true, isSellable: true } }, parents: { select: { parentRoomId: true } } },
    });
    const ids = rooms.flatMap((r) => [r.id, ...r.parents.map((p) => p.parentRoomId)]);
    const nights = await this.prisma.roomNight.findMany({
      where: { roomId: { in: ids }, night: { in: [prev, bd] } },
      select: { roomId: true, night: true, kind: true, outOfOrderId: true, reservationRoom: { select: { rushRequestedAt: true, reservation: { select: { id: true, code: true, status: true, adults: true, children: true, checkIn: true, checkOut: true, eta: true, earlyCheckIn: true, guest: { select: { fullName: true, vip: true } } } } } } },
    });
    const assigns = await this.prisma.hkAssignment.findMany({ where: { propertyId, businessDate: bd }, select: { roomId: true, userId: true } });
    // Yêu cầu của khách cần buồng phòng / kỹ thuật xử lý (khăn, dọn phòng, điều hoà…), hiện ngay trên thẻ phòng
    const reqs = await this.prisma.guestRequest.findMany({
      where: { propertyId, roomId: { in: rooms.map((r) => r.id) }, kind: { in: ['HOUSEKEEPING', 'MAINTENANCE'] }, status: { in: ['NEW', 'ACKNOWLEDGED'] } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, roomId: true, kind: true, preset: true, message: true, status: true, preferredTime: true },
    });
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: assigns.map((a) => a.userId) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const weights = await this.creditWeights(propertyId);
    // Rà giao diện 13/12: khoá cửa đang lỗi (pin yếu dưới ngưỡng, mất tín hiệu) hiện ngay trên thẻ phòng buồng phòng
    const lockFaults = new Map((await this.prisma.roomLockFault.findMany({ where: { propertyId, clearedAt: null }, select: { roomId: true, kind: true, batteryPct: true }, orderBy: { openedAt: 'desc' } })).map((f) => [f.roomId, { kind: f.kind, batteryPct: f.batteryPct }]));
    const byRoom = (id: string, night: Date) => nights.find((n) => n.roomId === id && n.night.getTime() === night.getTime());
    // 13/12/2026: kiểm tra phòng trước khi dọn (ảnh, video) và lỗi phòng còn đang sửa
    const rc = this.checks ? await this.checks.boardInfo(propertyId, rooms) : null;

    const out = rooms.map((r) => {
      const own = [r.id, ...r.parents.map((p) => p.parentRoomId)];
      const tonight = own.map((id) => byRoom(id, bd)).find(Boolean);
      const lastNight = own.map((id) => byRoom(id, prev)).find(Boolean);
      const tRes = tonight?.reservationRoom?.reservation;
      const lRes = lastNight?.reservationRoom?.reservation;
      const inHouseLast = lRes && lRes.status === ReservationStatus.CHECKED_IN;
      const departing = inHouseLast && fromDbDate(lRes.checkOut) === fromDbDate(bd);
      const arriving = tRes && fromDbDate(tRes.checkIn) === fromDbDate(bd) && (tRes.status === ReservationStatus.CONFIRMED || tRes.status === ReservationStatus.TENTATIVE);
      let front: FrontStatus = 'VACANT';
      if (tonight?.kind === RoomNightKind.OUT_OF_ORDER) front = 'OUT_OF_ORDER';
      else if (departing && arriving) front = 'DUE_OUT_ARRIVAL';
      else if (departing) front = 'DUE_OUT';
      else if (arriving) front = 'ARRIVAL';
      else if (tRes?.status === ReservationStatus.CHECKED_IN) front = 'OCCUPIED';
      const a = assigns.find((x) => x.roomId === r.id);
      // Ưu tiên: phòng có khách đến hôm nay mà chưa sạch, rồi phòng trả, rồi phòng khách ở tiếp, cuối cùng phòng trống.
      const dirty = r.hkStatus === S.DIRTY || r.hkStatus === S.CLEANING;
      const turnover = dirty && !!r.turnoverAt; // khách vừa trả phòng: dọn gấp
      const priority = front === 'OUT_OF_ORDER' ? 9 : (front === 'ARRIVAL' || front === 'DUE_OUT_ARRIVAL') && dirty ? 1 : front === 'DUE_OUT' || turnover ? 2 : front === 'OCCUPIED' && dirty ? 3 : dirty ? 4 : 5;
      // Phase 121: loại việc và điểm công; khách đến hôm nay là VIP / xin nhận sớm / giờ đến sớm thì dọn trước
      const taskType: HkTaskTypeCode | null = front === 'OUT_OF_ORDER' || r.hkStatus === S.OUT_OF_SERVICE ? null : hkTaskType({ dirty, departure: !!departing || turnover, occupied: front === 'OCCUPIED', villa: r.kind === RoomKind.VILLA_ROOM, deepCleanDue: !!r.deepCleanDueAt });
      const arrival = arriving ? tRes : null;
      const rush = !!arriving && dirty && !!tonight?.reservationRoom?.rushRequestedAt; // lễ tân báo dọn gấp cho khách sắp nhận
      return {
        id: r.id,
        number: r.number,
        roomType: r.roomType.name,
        houseUse: !r.roomType.isSellable, // phòng loại Nội bộ: vẫn dọn, không tính công suất
        hkStatus: r.hkStatus,
        frontStatus: front,
        guest: (tRes ?? (departing ? lRes : undefined))?.guest.fullName ?? null,
        reservationCode: (tRes ?? (departing ? lRes : undefined))?.code ?? null,
        reservationId: (tRes ?? (departing ? lRes : undefined))?.id ?? null,
        inHouse: tRes?.status === ReservationStatus.CHECKED_IN ? { adults: tRes.adults, children: tRes.children, checkOut: fromDbDate(tRes.checkOut) } : null,
        assignedTo: a ? { id: a.userId, name: users.get(a.userId) ?? '' } : null,
        requests: reqs.filter((q) => q.roomId === r.id).map((q) => ({ id: q.id, kind: q.kind, status: q.status, text: (q.preset ? conciergePreset(q.preset)?.vi : null) ?? q.message ?? '', note: q.preset && q.message ? q.message : null, preferredTime: q.preferredTime })),
        // Phòng vừa trả vừa đến: khách đang trả phòng để lễ tân thao tác ngay trên sơ đồ phòng
        departing: departing && arriving && lRes ? { id: lRes.id, code: lRes.code, guest: lRes.guest.fullName } : null,
        turnover,
        rush,
        outOfOrderId: tonight?.kind === RoomNightKind.OUT_OF_ORDER ? (tonight.outOfOrderId ?? null) : null,
        priority,
        roomTypeCode: r.roomType.code,
        taskType,
        credits: taskType ? weights[taskType] : 0,
        deepCleanDue: !!r.deepCleanDueAt,
        arrival: arrival ? { eta: arrival.eta, vip: arrival.guest.vip, earlyCheckIn: arrival.earlyCheckIn } : null,
        lockFault: lockFaults.get(r.id) ?? null,
        precleanDone: rc?.checked.has(r.id) ?? false,
        precleanRequired: rc?.mode === 'REQUIRED' && turnover && !rc.checked.has(r.id),
        openDefects: rc?.defects.get(r.id) ?? 0,
      };
    });
    // Phòng lễ tân báo gấp mà chưa giao cho ai: hiện ở danh sách của mọi người, để ai nghe chuông cũng thấy phòng cần dọn
    const list = onlyMine ? out.filter((r) => r.assignedTo?.id === user.id || (r.rush && !r.assignedTo)) : out;
    list.sort((a, b) => hkQueueCompare({ priority: a.priority, rush: a.rush, vip: !!a.arrival?.vip, earlyCheckIn: !!a.arrival?.earlyCheckIn, eta: a.arrival?.eta ?? null, number: a.number }, { priority: b.priority, rush: b.rush, vip: !!b.arrival?.vip, earlyCheckIn: !!b.arrival?.earlyCheckIn, eta: b.arrival?.eta ?? null, number: b.number }));
    const count = (s: HousekeepingStatus) => out.filter((r) => r.hkStatus === s).length;
    return { propertyId, businessDate: fromDbDate(bd), precleanMode: rc?.mode ?? 'OFF', summary: { dirty: count(S.DIRTY), cleaning: count(S.CLEANING), clean: count(S.CLEAN), inspected: count(S.INSPECTED), outOfOrder: out.filter((r) => r.frontStatus === 'OUT_OF_ORDER').length }, rooms: list };
  }

  /** Phase 121: điểm công từng loại việc của cơ sở (mặc định khi chưa đặt) */
  async creditWeights(propertyId: string): Promise<Record<HkTaskTypeCode, number>> {
    const rows = await this.prisma.hkCreditWeight.findMany({ where: { propertyId } });
    const out = { ...DEFAULT_HK_CREDITS };
    for (const r of rows) out[r.taskType] = r.credits;
    return out;
  }

  /**
   * Phase 90: lễ tân bắt đầu trả phòng -> gọi buồng phòng kiểm phòng ngay (sự kiện CHECKOUT_INSPECTION_REQUEST tới màn hình
   * buồng phòng của cơ sở và tới người được phân công dọn phòng đó hôm nay). Phòng đã kiểm rồi thì không gọi lại.
   */
  async requestCheckoutInspection(reservationId: string, user: AuthUser) {
    const res = await this.prisma.reservation.findUnique({ where: { id: reservationId }, include: { rooms: { include: { room: { select: { id: true, number: true } } } } } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    if (res.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ gọi kiểm phòng khi khách đang ở');
    const pending = res.rooms.filter((r) => !r.departureCheckedAt);
    if (!pending.length) return { requested: 0, rooms: [] as string[], alreadyChecked: true };
    const now = new Date();
    const by = user.fullName || user.username;
    await this.prisma.$transaction(async (tx) => {
      await tx.reservationRoom.updateMany({ where: { id: { in: pending.map((r) => r.id) } }, data: { inspectionRequestedAt: now, inspectionRequestedBy: by } });
      await this.audit.log(tx, { actor: user.username, propertyId: res.propertyId, action: 'room.checkout_inspection_request', entity: 'reservation', entityId: res.id, after: { rooms: pending.map((r) => r.room.number) } });
    });
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: res.propertyId }, select: { businessDate: true } });
    const assigned = await this.prisma.hkAssignment.findMany({ where: { propertyId: res.propertyId, businessDate: prop.businessDate, roomId: { in: pending.map((r) => r.roomId) } }, select: { userId: true } });
    const payload = { reservationId: res.id, code: res.code, rooms: pending.map((r) => ({ roomId: r.roomId, number: r.room.number })), requestedBy: by, requestedAt: now };
    this.rt.emit([`property:${res.propertyId}`, ...new Set(assigned.map((a) => `user:${a.userId}`))], 'CHECKOUT_INSPECTION_REQUEST', payload);
    return { requested: pending.length, rooms: pending.map((r) => r.room.number), alreadyChecked: false };
  }

  /**
   * Lễ tân báo buồng phòng dọn gấp phòng của khách đến hôm nay (nút "Báo dọn gấp" ở Quầy lễ tân). Phòng lên đầu hàng đợi dọn,
   * màn hình buồng phòng và người được phân công nhận sự kiện RUSH_CLEAN_REQUEST. Đã báo rồi thì không báo lại.
   */
  async requestRushClean(reservationId: string, user: AuthUser) {
    const res = await this.prisma.reservation.findUnique({ where: { id: reservationId }, include: { property: { select: { businessDate: true } }, rooms: { include: { room: { select: { number: true, hkStatus: true } } } } } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    const bd = res.property.businessDate;
    if (res.status !== ReservationStatus.CONFIRMED || res.checkIn.getTime() !== bd.getTime()) throw new ConflictException('Chỉ báo dọn gấp cho khách đến hôm nay chưa nhận phòng');
    const dirty = res.rooms.filter((r) => r.room.hkStatus === S.DIRTY || r.room.hkStatus === S.CLEANING);
    if (!dirty.length) throw new ConflictException('Phòng không còn chờ dọn, tải lại trang để xem trạng thái mới');
    const by = user.fullName || user.username;
    const now = new Date();
    // Chỉ dòng chưa báo mới được ghi: hai người bấm cùng lúc thì một người báo, buồng phòng không nhận chuông hai lần
    const sent = await this.prisma.$transaction(async (tx) => {
      const out: typeof dirty = [];
      for (const r of dirty) if ((await tx.reservationRoom.updateMany({ where: { id: r.id, rushRequestedAt: null }, data: { rushRequestedAt: now, rushRequestedBy: by } })).count) out.push(r);
      if (out.length) await this.audit.log(tx, { actor: user.username, propertyId: res.propertyId, action: 'room.rush_clean_request', entity: 'reservation', entityId: res.id, after: { rooms: out.map((r) => r.room.number) } });
      return out;
    });
    if (!sent.length) return { requested: 0, rooms: dirty.map((r) => r.room.number), alreadyRequested: true };
    const assigned = await this.prisma.hkAssignment.findMany({ where: { propertyId: res.propertyId, businessDate: bd, roomId: { in: sent.map((r) => r.roomId) } }, select: { userId: true } });
    this.rt.emit([`property:${res.propertyId}`, ...new Set(assigned.map((a) => `user:${a.userId}`))], 'RUSH_CLEAN_REQUEST', { reservationId: res.id, code: res.code, eta: res.eta, rooms: sent.map((r) => ({ roomId: r.roomId, number: r.room.number })), requestedBy: by, requestedAt: now });
    return { requested: sent.length, rooms: sent.map((r) => r.room.number), alreadyRequested: false };
  }

  /** Yêu cầu kiểm phòng trả đang chờ của cơ sở (buồng phòng mở màn hình là thấy, không cần chờ sự kiện) */
  async pendingCheckoutInspections(propertyId: string) {
    const rows = await this.prisma.reservationRoom.findMany({
      where: { inspectionRequestedAt: { not: null }, departureCheckedAt: null, reservation: { propertyId, status: ReservationStatus.CHECKED_IN } },
      select: { roomId: true, inspectionRequestedAt: true, inspectionRequestedBy: true, room: { select: { number: true } }, reservation: { select: { id: true, code: true } } },
      orderBy: { inspectionRequestedAt: 'asc' },
    });
    return rows.map((r) => ({ reservationId: r.reservation.id, code: r.reservation.code, roomId: r.roomId, number: r.room.number, requestedAt: r.inspectionRequestedAt, requestedBy: r.inspectionRequestedBy }));
  }

  /** Phase 90: buồng phòng chụp ảnh hư hỏng (riêng tư, nhóm DAMAGE) trước khi ghi bồi thường */
  async uploadDamagePhoto(reservationId: string, file: { buffer: Buffer; originalname?: string } | undefined, user: AuthUser) {
    const res = await this.prisma.reservation.findUnique({ where: { id: reservationId }, select: { propertyId: true, code: true, status: true } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    if (res.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ chụp ảnh hư hỏng khi khách đang ở');
    const m = await this.media.store(res.propertyId, file, { category: 'DAMAGE', title: `Hư hỏng ${res.code}`, status: MediaStatus.APPROVED }, user);
    return { photoId: m.id };
  }

  /**
   * Kiểm phòng trước khi khách trả phòng (buồng phòng): ghi đã kiểm, ghi chú hư hỏng, minibar và bồi thường hư hỏng vào folio chính.
   * Phase 90: bấm một chạm "Không dùng gì" (NO_CONSUMPTION) hoặc kê từng món minibar / hư hỏng (DAMAGE, TK 711, không VAT),
   * kèm ảnh chứng minh tuỳ chọn. Lễ tân thấy kết quả ngay (sự kiện room.departure_checked) trước khi thu tiền, trả phòng.
   */
  async departureCheck(reservationId: string, dto: { roomId: string; note?: string; noConsumption?: boolean; minibar?: { description: string; gross: string; quantity?: number }[]; damages?: { description: string; gross: string }[]; photoId?: string }, user: AuthUser) {
    const items = dto.minibar ?? [];
    const damages = dto.damages ?? [];
    if (dto.noConsumption && (items.length || damages.length)) throw new BadRequestException('Đã chọn "Không dùng gì" thì không kê minibar / hư hỏng');
    if (dto.photoId && !damages.length && !items.length) throw new BadRequestException('Ảnh chứng minh đi kèm khoản minibar / hư hỏng');
    const out = await this.prisma.$transaction(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id: reservationId }, include: { rooms: { include: { room: { select: { number: true } } } }, folios: { where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' } } } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      if (res.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ kiểm phòng khi khách đang ở');
      const rr = res.rooms.find((x) => x.roomId === dto.roomId);
      if (!rr) throw new BadRequestException('Phòng không thuộc đặt phòng này');
      if ((items.length || damages.length) && !res.folios.length) throw new ConflictException('Đặt phòng không còn folio mở để ghi minibar / bồi thường');
      if (dto.photoId) {
        const p = await tx.mediaAsset.findFirst({ where: { id: dto.photoId, propertyId: res.propertyId, category: 'DAMAGE' }, select: { id: true } });
        if (!p) throw new BadRequestException('Ảnh hư hỏng không hợp lệ');
      }
      const property = await tx.property.findUniqueOrThrow({ where: { id: res.propertyId } });
      let posted = 0n;
      let damageTotal = 0n;
      for (const it of items) {
        const gross = BigInt(it.gross);
        if (gross <= 0n) throw new BadRequestException('Số tiền minibar phải lớn hơn 0');
        const to = await routeFolioTx(tx, res.id, 'MINIBAR', res.folios[0].id);
        await this.folio.chargeTx(tx, { folioId: to.folioId, property, department: 'MINIBAR', gross, description: `${to.prefix}Minibar phòng ${rr.room.number}: ${it.description}`, quantity: it.quantity, actor: user.username });
        posted += gross;
      }
      for (const d of damages) {
        const gross = BigInt(d.gross);
        if (gross <= 0n) throw new BadRequestException('Số tiền bồi thường phải lớn hơn 0');
        const to = await routeFolioTx(tx, res.id, 'DAMAGE', res.folios[0].id);
        await this.folio.chargeTx(tx, { folioId: to.folioId, property, department: 'DAMAGE', gross, description: `${to.prefix}Bồi thường phòng ${rr.room.number}: ${d.description}${dto.photoId ? ' (có ảnh)' : ''}`, actor: user.username });
        damageTotal += gross;
      }
      const now = new Date();
      const result = items.length || damages.length ? 'CHARGED' : 'NO_CONSUMPTION';
      await tx.reservationRoom.update({ where: { id: rr.id }, data: { departureCheckedAt: now, departureCheckedBy: user.fullName || user.username, departureNote: dto.note?.trim() || null, departureResult: result, departurePhotoId: dto.photoId ?? null } });
      await this.audit.log(tx, { actor: user.username, propertyId: res.propertyId, action: 'room.departure_check', entity: 'reservation', entityId: res.id, after: { room: rr.room.number, result, minibarItems: items.length, minibarTotal: posted.toString(), damageItems: damages.length, damageTotal: damageTotal.toString(), photoId: dto.photoId ?? null, note: dto.note ?? null, requestedAt: rr.inspectionRequestedAt, minutesSinceRequest: rr.inspectionRequestedAt ? Math.round((now.getTime() - rr.inspectionRequestedAt.getTime()) / 60_000) : null } });
      return { propertyId: res.propertyId, reservationId: res.id, room: rr.room.number, checkedAt: now, result, minibarTotal: posted, damageTotal };
    });
    this.rt.emit([`property:${out.propertyId}`, `folio-res:${out.reservationId}`], 'room.departure_checked', { reservationId: out.reservationId, room: out.room, result: out.result, minibarTotal: out.minibarTotal, damageTotal: out.damageTotal });
    return out;
  }

  /**
   * Ghi minibar khi khách đang ở (14/12/2026): buồng phòng bổ sung minibar khi dọn, hoặc lễ tân ghi khi khách gọi.
   * Danh sách phòng đang có khách của cơ sở và các món minibar hay ghi gần đây (giá lần ghi gần nhất) để bấm chọn nhanh.
   */
  async minibarRooms(propertyId: string) {
    const rows = await this.prisma.reservationRoom.findMany({
      where: { reservation: { propertyId, status: ReservationStatus.CHECKED_IN } },
      select: { roomId: true, room: { select: { number: true } }, reservation: { select: { id: true, code: true, checkOut: true, guest: { select: { fullName: true } }, folios: { where: { status: 'OPEN' }, select: { id: true } } } } },
    });
    const rooms = rows
      .map((r) => ({ reservationId: r.reservation.id, code: r.reservation.code, roomId: r.roomId, number: r.room.number, guest: r.reservation.guest.fullName, checkOut: fromDbDate(r.reservation.checkOut), hasOpenFolio: r.reservation.folios.length > 0 }))
      .sort((a, b) => a.number.localeCompare(b.number, 'vi', { numeric: true }));
    const since = new Date(Date.now() - 60 * 24 * 3600_000);
    const lines = await this.prisma.folioLine.findMany({
      where: { propertyId, department: 'MINIBAR', type: 'CHARGE', gross: { gt: 0 }, createdAt: { gte: since } },
      select: { description: true, gross: true, quantity: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const recent = new Map<string, { description: string; unitPrice: string; count: number }>();
    for (const l of lines) {
      const name = minibarItemName(l.description);
      if (!name) continue;
      const key = name.toLocaleLowerCase('vi');
      const q = Math.max(1, Number(l.quantity) || 1);
      const hit = recent.get(key);
      if (hit) hit.count += 1;
      else recent.set(key, { description: name, unitPrice: (BigInt(l.gross) / BigInt(q)).toString(), count: 1 });
    }
    return { propertyId, rooms, recentItems: [...recent.values()].sort((a, b) => b.count - a.count).slice(0, 12) };
  }

  /**
   * Ghi minibar cho khách đang ở: từng món (đơn giá x số lượng) đi qua routeFolioTx như đường kiểm phòng trả, nên folio tổng của đoàn,
   * quy tắc định tuyến của đặt phòng vẫn áp dụng. requestId chống ghi trùng khi bấm hai lần hoặc mạng gửi lại (sourceKey từng dòng).
   */
  async postMinibar(reservationId: string, dto: { roomId: string; requestId: string; items: { description: string; unitPrice: string; quantity: number }[]; note?: string }, user: AuthUser) {
    if (!dto.items?.length) throw new BadRequestException('Chưa có món minibar nào');
    const keyOf = (i: number) => `MINIBAR:${dto.requestId}:${i}`;
    const out = await this.prisma.$transaction(async (tx) => {
      const head = await tx.reservation.findUnique({ where: { id: reservationId }, select: { propertyId: true } });
      if (!head) throw new NotFoundException('Không có đặt phòng');
      const property = await lockPropertyShared(tx, head.propertyId);
      const res = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, include: { rooms: { include: { room: { select: { number: true } } } }, folios: { where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' } } } });
      if (res.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ ghi minibar khi khách đang ở');
      const rr = res.rooms.find((x) => x.roomId === dto.roomId);
      if (!rr) throw new BadRequestException('Phòng không thuộc đặt phòng này');
      if (!res.folios.length) throw new ConflictException('Đặt phòng không còn folio mở để ghi minibar');
      // Gửi lại cùng requestId: trả kết quả lần trước, không ghi thêm
      const prior = await tx.folioLine.findMany({ where: { sourceKey: { in: dto.items.map((_, i) => keyOf(i)) } }, select: { gross: true } });
      if (prior.length) return { duplicate: true, propertyId: res.propertyId, reservationId: res.id, room: rr.room.number, items: prior.length, total: prior.reduce((s, l) => s + BigInt(l.gross), 0n), routed: 0 };
      let total = 0n;
      let routed = 0;
      for (const [i, it] of dto.items.entries()) {
        const name = it.description.trim();
        if (name.length < 2) throw new BadRequestException('Tên món minibar tối thiểu 2 ký tự');
        const qty = it.quantity ?? 1;
        const gross = BigInt(it.unitPrice) * BigInt(qty);
        if (gross <= 0n) throw new BadRequestException('Số tiền minibar phải lớn hơn 0');
        const to = await routeFolioTx(tx, res.id, 'MINIBAR', res.folios[0].id);
        if (to.routed) routed += 1;
        await this.folio.chargeTx(tx, { folioId: to.folioId, property, department: 'MINIBAR', gross, quantity: qty, description: `${to.prefix}Minibar phòng ${rr.room.number}: ${name}`, sourceKey: keyOf(i), actor: user.username });
        total += gross;
      }
      await this.audit.log(tx, { actor: user.username, propertyId: res.propertyId, action: 'room.minibar_post', entity: 'reservation', entityId: res.id, after: { room: rr.room.number, items: dto.items.map((x) => ({ description: x.description.trim(), unitPrice: x.unitPrice, quantity: x.quantity ?? 1 })), total: total.toString(), routed, note: dto.note?.trim() || null, requestId: dto.requestId } });
      return { duplicate: false, propertyId: res.propertyId, reservationId: res.id, room: rr.room.number, items: dto.items.length, total, routed };
    });
    if (!out.duplicate) this.rt.emit([`property:${out.propertyId}`, `folio-res:${out.reservationId}`], 'room.minibar_posted', { reservationId: out.reservationId, room: out.room, total: out.total, by: user.fullName || user.username });
    return out;
  }

  /**
   * Hotel Status: toàn cảnh phòng trong ngày kinh doanh (kết hợp trạng thái lễ tân và buồng phòng)
   * cùng house count: phòng có khách, trống sạch/bẩn, hỏng, khách đến/đi, số khách đang ở.
   */
  async hotelStatus(propertyId: string, user: AuthUser) {
    const b = await this.board(propertyId, user, false);
    const bd = toDbDate(b.businessDate);
    const rooms = [...b.rooms].sort((x, y) => x.number.localeCompare(y.number, 'vi', { numeric: true }));
    const occ = (r: (typeof rooms)[number]) => r.inHouse !== null;
    const clean = (r: (typeof rooms)[number]) => r.hkStatus === S.CLEAN || r.hkStatus === S.INSPECTED;
    const ooo = (r: (typeof rooms)[number]) => r.frontStatus === 'OUT_OF_ORDER';
    const oos = (r: (typeof rooms)[number]) => r.hkStatus === S.OUT_OF_SERVICE;
    const [arrDone, arrDue, depDone, depDue, sold] = await Promise.all([
      this.prisma.reservation.count({ where: { propertyId, checkIn: bd, status: ReservationStatus.CHECKED_IN } }),
      this.prisma.reservation.count({ where: { propertyId, checkIn: bd, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.TENTATIVE] } } }),
      this.prisma.reservation.count({ where: { propertyId, checkOut: bd, status: ReservationStatus.CHECKED_OUT } }),
      this.prisma.reservation.count({ where: { propertyId, checkOut: bd, status: ReservationStatus.CHECKED_IN } }),
      this.prisma.roomNight.count({ where: { propertyId, night: bd, kind: RoomNightKind.OCCUPIED, AND: [SOLD_NIGHT] } }),
    ]);
    const inHouse = rooms.filter(occ);
    // Công suất đêm nay: đêm phòng đã bán, gồm khách sắp đến, cùng cách tính với Trang chủ lễ tân và Báo cáo tổng quan (không gồm loại Nội bộ)
    const forSale = rooms.filter((r) => !r.houseUse);
    const sellable = forSale.length - forSale.filter(ooo).length;
    const summary = {
      total: rooms.length,
      occupied: inHouse.length,
      // tử số và mẫu số của công suất: chỉ phòng mở bán
      sold,
      sellable,
      occupancyPct: sellable ? Math.round((sold * 100) / sellable) : 0,
      vacantClean: rooms.filter((r) => !occ(r) && !ooo(r) && !oos(r) && clean(r)).length,
      vacantDirty: rooms.filter((r) => !occ(r) && !ooo(r) && !oos(r) && !clean(r)).length,
      occupiedClean: inHouse.filter(clean).length,
      occupiedDirty: inHouse.filter((r) => !clean(r)).length,
      outOfOrder: rooms.filter(ooo).length,
      outOfService: rooms.filter(oos).length,
      arrivals: { done: arrDone, due: arrDue },
      departures: { done: depDone, due: depDue },
      guests: { adults: inHouse.reduce((s, r) => s + (r.inHouse?.adults ?? 0), 0), children: inHouse.reduce((s, r) => s + (r.inHouse?.children ?? 0), 0) },
      arrivalNotReady: rooms.filter((r) => (r.frontStatus === 'ARRIVAL' || r.frontStatus === 'DUE_OUT_ARRIVAL') && r.hkStatus !== S.INSPECTED && r.hkStatus !== S.CLEAN).length,
    };
    const flags = await this.roomFlags(rooms.filter((r) => r.reservationId).map((r) => r.reservationId!));
    return { propertyId, businessDate: b.businessDate, summary, rooms: rooms.map(({ priority: _p, ...r }) => ({ ...r, flags: r.reservationId ? (flags.get(r.reservationId) ?? []) : [] })) };
  }

  /**
   * Cờ trên ô phòng (rà giao diện 13/12): khách VIP, folio còn nợ (khách đang ở), thiếu thông tin khai báo lưu trú (khách đang ở:
   * chưa khai người ở, hoặc người ở thiếu giới tính / ngày sinh / giấy tờ / ngày nhập cảnh). Chỉ trả cờ, không trả dữ liệu cá nhân.
   */
  private async roomFlags(ids: string[]): Promise<Map<string, RoomFlag[]>> {
    const out = new Map<string, RoomFlag[]>();
    if (!ids.length) return out;
    const res = await this.prisma.reservation.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, status: true, guest: { select: { vip: true } }, occupants: { where: { leftAt: null }, select: { fullName: true, gender: true, dateOfBirth: true, nationality: true, idType: true, idNumber: true, entryDate: true } }, folios: { select: { id: true } } },
    });
    const folioIds = res.flatMap((r) => r.folios.map((f) => f.id));
    const [lines, pays] = folioIds.length
      ? await Promise.all([
          this.prisma.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { gross: true } }),
          this.prisma.payment.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { amount: true } }),
        ])
      : [[], []];
    const bal = new Map<string, bigint>();
    for (const l of lines) bal.set(l.folioId, (bal.get(l.folioId) ?? 0n) + (l._sum.gross ?? 0n));
    for (const p of pays) bal.set(p.folioId, (bal.get(p.folioId) ?? 0n) - (p._sum.amount ?? 0n));
    for (const r of res) {
      const f: RoomFlag[] = [];
      if (r.guest.vip) f.push('VIP');
      const inHouse = r.status === ReservationStatus.CHECKED_IN;
      if (inHouse && r.folios.reduce((a, x) => a + (bal.get(x.id) ?? 0n), 0n) > 0n) f.push('BALANCE');
      if (inHouse && (!r.occupants.length || r.occupants.some((o) => missingFields(o).length > 0))) f.push('RESIDENCE');
      out.set(r.id, f);
    }
    return out;
  }

  async setStatus(roomId: string, to: HousekeepingStatus, user: AuthUser, note?: string, revert = false, until?: string) {
    const room = await this.prisma.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('Không có phòng');
    if (to === S.OUT_OF_ORDER) throw new BadRequestException('Báo hỏng dùng chức năng Out of Order (có ngày và lý do)');
    if (to === S.INSPECTED && !can(user, [Role.MANAGER, Role.HOUSEKEEPING], room.propertyId)) throw new ForbiddenException('Không có quyền kiểm phòng');
    if (to === S.OUT_OF_SERVICE && !can(user, [Role.MANAGER, Role.FRONT_OFFICE], room.propertyId)) throw new ForbiddenException('Chỉ lễ tân, quản lý được tạm ngừng phòng');
    if (to === S.OUT_OF_SERVICE && !revert && ((note ?? '').trim().length < 3 || !until)) throw new BadRequestException('Tạm ngừng phòng cần lý do và ngày dự kiến xong');
    const out = await this.prisma.$transaction(async (tx) => {
      // khoá dòng phòng để hai người bấm cùng lúc không chuyển sai
      await tx.$queryRaw`SELECT id FROM rooms WHERE id = ${roomId}::uuid FOR UPDATE`;
      const cur = await tx.room.findUniqueOrThrow({ where: { id: roomId } });
      if (cur.hkStatus === to) return cur;
      let undo = false;
      if (revert) {
        // Hoàn tác: chỉ lần đổi gần nhất của phòng, do chính người này, trong 10 phút, và đúng về trạng thái trước đó
        const last = await tx.auditLog.findFirst({ where: { entity: 'room', entityId: roomId, action: 'room.hk_status' }, orderBy: { id: 'desc' } });
        const b = (last?.before as { hkStatus?: string } | null)?.hkStatus;
        const a = (last?.after as { hkStatus?: string } | null)?.hkStatus;
        undo = !!last && last.actor === user.username && Date.now() - last.at.getTime() <= 10 * 60_000 && b === to && a === cur.hkStatus;
        if (!undo) throw new ConflictException('Không hoàn tác được: đã quá 10 phút hoặc phòng đã được người khác đổi');
      } else if (!NEXT[cur.hkStatus].includes(to)) throw new ConflictException(`Không chuyển được từ ${cur.hkStatus} sang ${to}`);
      // 13/12/2026: cơ sở bắt buộc kiểm tra trước khi dọn: phòng khách vừa trả phải có ảnh / video kiểm tra từ lúc trả
      if (!undo && cur.hkStatus === S.DIRTY && (to === S.CLEANING || to === S.CLEAN) && cur.turnoverAt && (await this.checks?.precleanMissing(tx, cur.propertyId, roomId, cur.turnoverAt))) {
        throw new ConflictException({ statusCode: 409, code: 'PRECLEAN_CHECK_REQUIRED', message: `Phòng ${cur.number} khách vừa trả: chụp ảnh / quay video kiểm tra phòng trước khi dọn` });
      }
      const oos = to === S.OUT_OF_SERVICE ? { oosReason: note?.trim() ?? null, oosUntil: until ? toDbDate(until) : null } : cur.hkStatus === S.OUT_OF_SERVICE ? { oosReason: null, oosUntil: null } : {};
      // phòng đã sạch / đã kiểm: hết cờ dọn gấp sau trả phòng
      const upd = await tx.room.update({ where: { id: roomId }, data: { hkStatus: to, ...oos, ...(to === S.CLEAN || to === S.INSPECTED ? { turnoverAt: null, ...(cur.deepCleanDueAt && !undo ? { deepCleanDueAt: null, lastDeepCleanAt: new Date() } : {}) } : {}) } });
      await this.audit.log(tx, { actor: user.username, propertyId: cur.propertyId, action: 'room.hk_status', entity: 'room', entityId: roomId, before: { hkStatus: cur.hkStatus }, after: { hkStatus: to, note, ...(undo ? { revert: true } : {}), ...(to === S.CLEAN && cur.turnoverAt && !undo ? { turnoverMin: Math.round((Date.now() - cur.turnoverAt.getTime()) / 60_000) } : {}) } });
      // hết chờ dọn: bỏ dấu "lễ tân báo dọn gấp", lần sau phòng bẩn lại thì phải báo mới
      if (to === S.CLEAN || to === S.INSPECTED) await tx.reservationRoom.updateMany({ where: { roomId, rushRequestedAt: { not: null }, reservation: { status: ReservationStatus.CONFIRMED } }, data: { rushRequestedAt: null, rushRequestedBy: null } });
      return upd;
    });
    this.rt.emit([`property:${room.propertyId}`], 'room.status', { roomId, number: room.number, hkStatus: out.hkStatus, by: user.fullName });
    // Phase 124: quy tắc tự động (vd phòng khách VIP đến đã kiểm xong thì báo lễ tân); không chạy khi hoàn tác
    if (!revert) this.automation?.fire('ROOM_STATUS_CHANGED', room.propertyId, roomId);
    return out;
  }

  /**
   * Nhân viên buồng phòng của cơ sở (vai trò trực tiếp hoặc qua chức danh), kèm số phòng được giao hôm nay
   * và số phòng còn bẩn/đang dọn trong phần được giao: để trưởng bộ phận chia việc đều.
   */
  async staff(propertyId: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const users = await this.prisma.user.findMany({ where: { isActive: true }, include: { roles: true, positions: { include: { position: true } } }, orderBy: { fullName: 'asc' } });
    const hk = users.filter((u) => isHkStaff(toAuthUser(u), propertyId));
    const assigns = await this.prisma.hkAssignment.findMany({ where: { propertyId, businessDate: prop.businessDate }, select: { userId: true, roomId: true } });
    const rooms = await this.prisma.room.findMany({ where: { id: { in: assigns.map((a) => a.roomId) } }, select: { id: true, hkStatus: true } });
    const st = new Map(rooms.map((r) => [r.id, r.hkStatus]));
    return hk.map((u) => {
      const mine = assigns.filter((a) => a.userId === u.id);
      return { id: u.id, fullName: u.fullName, rooms: mine.length, todo: mine.filter((a) => st.get(a.roomId) === S.DIRTY || st.get(a.roomId) === S.CLEANING).length };
    });
  }

  async assign(propertyId: string, roomIds: string[], userId: string | null, by: AuthUser) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    if (userId) {
      const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: true, positions: { include: { position: true } } } });
      if (!u || !u.isActive) throw new BadRequestException('Không có nhân viên này');
      // Vai trò hiệu lực gồm cả vai trò của chức danh (vd "Buồng phòng kiêm"), không chỉ vai trò gán trực tiếp
      if (!isHkStaff(toAuthUser(u), propertyId)) throw new BadRequestException('Nhân viên không thuộc buồng phòng của cơ sở này');
    }
    const rooms = await this.prisma.room.findMany({ where: { id: { in: roomIds }, propertyId }, select: { id: true } });
    if (rooms.length !== roomIds.length) throw new BadRequestException('Có phòng không thuộc cơ sở này');
    await this.prisma.$transaction(async (tx) => {
      await tx.hkAssignment.deleteMany({ where: { roomId: { in: roomIds }, businessDate: prop.businessDate } });
      if (userId) await tx.hkAssignment.createMany({ data: roomIds.map((roomId) => ({ propertyId, businessDate: prop.businessDate, roomId, userId, assignedBy: by.username })) });
      await this.audit.log(tx, { actor: by.username, propertyId, action: 'hk.assign', entity: 'hk_assignment', after: { roomIds, userId, businessDate: fromDbDate(prop.businessDate) } });
    });
    this.rt.emit([`property:${propertyId}`], 'hk.assigned', { roomIds, userId });
    return { assigned: roomIds.length };
  }

  /** Báo hỏng: ghi room_nights OUT_OF_ORDER cho các đêm [from, to) nên phòng không bán được. */
  async outOfOrder(roomId: string, d: { from: string; to: string; reason: string; ticketRef?: string }, user: AuthUser) {
    const nights = nightsBetween(d.from, d.to);
    const room = await this.prisma.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('Không có phòng');
    const res = await this.prisma.serializable(async (tx) => {
      const prop = await lockPropertyShared(tx, room.propertyId);
      if (d.from < fromDbDate(prop.businessDate)) throw new BadRequestException('Ngày bắt đầu trước ngày kinh doanh');
      const links = (await this.inventory.lockRooms(tx, [roomId])).get(roomId)!;
      const busy = await tx.roomNight.findMany({ where: { roomId: { in: [roomId, ...links.parents, ...links.children] }, night: { in: nights.map(toDbDate) } }, orderBy: { night: 'asc' }, select: { night: true, kind: true, reservationRoom: { select: { reservation: { select: { id: true, code: true, status: true, guest: { select: { fullName: true } } } } } } } });
      if (busy.length) {
        // Liệt kê mọi đặt phòng bị ảnh hưởng để lễ tân đổi phòng trước khi báo hỏng
        const byRes = new Map<string, { id: string; code: string; status: string; guest: string; nights: string[] }>();
        for (const b of busy) {
          const r = b.reservationRoom?.reservation;
          const k = r?.id ?? b.kind;
          const e = byRes.get(k) ?? { id: r?.id ?? '', code: r?.code ?? (b.kind === RoomNightKind.OUT_OF_ORDER ? 'Đang báo hỏng' : 'Khoá phòng liên kết'), status: r?.status ?? b.kind, guest: r?.guest.fullName ?? '', nights: [] };
          e.nights.push(fromDbDate(b.night));
          byRes.set(k, e);
        }
        const conflicts = [...byRes.values()];
        throw new ConflictException({ statusCode: 409, message: `Phòng (hoặc phòng liên kết) đã có ${conflicts.length} chiếm dụng trong khoảng này (${conflicts.map((c) => c.code).join(', ')}): đổi phòng cho khách trước khi báo hỏng`, conflicts });
      }
      const ooo = await tx.roomOutOfOrder.create({ data: { propertyId: room.propertyId, roomId, fromDate: toDbDate(d.from), toDate: toDbDate(d.to), reason: d.reason, ticketRef: d.ticketRef?.trim() || null, createdBy: user.username } });
      try {
        await tx.roomNight.createMany({ data: nights.map((n) => ({ propertyId: room.propertyId, roomId, night: toDbDate(n), kind: RoomNightKind.OUT_OF_ORDER, outOfOrderId: ooo.id })) });
      } catch (e) {
        if (isUniqueViolation(e)) throw new ConflictException('Phòng vừa được giữ bởi giao dịch khác');
        throw e;
      }
      if (d.from === fromDbDate(prop.businessDate)) await tx.room.update({ where: { id: roomId }, data: { hkStatus: S.OUT_OF_ORDER } });
      await this.audit.log(tx, { actor: user.username, propertyId: room.propertyId, action: 'room.out_of_order', entity: 'room', entityId: roomId, after: { from: d.from, to: d.to, reason: d.reason } });
      return ooo;
    });
    this.rt.emit([`property:${room.propertyId}`], 'room.status', { roomId, number: room.number, hkStatus: 'OUT_OF_ORDER', by: user.fullName });
    return res;
  }

  /** Sửa xong: nhả các đêm OUT_OF_ORDER từ ngày kinh doanh trở đi, phòng về DIRTY để dọn trước khi bán. */
  async returnToService(oooId: string, user: AuthUser) {
    const o = await this.prisma.roomOutOfOrder.findUnique({ where: { id: oooId } });
    if (!o) throw new NotFoundException('Không có phiếu báo hỏng');
    if (o.releasedAt) throw new ConflictException('Phiếu đã đóng');
    const out = await this.prisma.serializable(async (tx) => {
      const prop = await lockPropertyShared(tx, o.propertyId);
      await this.inventory.lockRooms(tx, [o.roomId]);
      const freed = await tx.roomNight.deleteMany({ where: { outOfOrderId: o.id, night: { gte: prop.businessDate } } });
      await tx.roomOutOfOrder.update({ where: { id: o.id }, data: { releasedAt: new Date(), releasedBy: user.username } });
      const room = await tx.room.findUniqueOrThrow({ where: { id: o.roomId } });
      if (room.hkStatus === S.OUT_OF_ORDER) await tx.room.update({ where: { id: o.roomId }, data: { hkStatus: S.DIRTY } });
      await this.audit.log(tx, { actor: user.username, propertyId: o.propertyId, action: 'room.return_to_service', entity: 'room', entityId: o.roomId, after: { outOfOrderId: o.id, freedNights: freed.count } });
      return { freedNights: freed.count, room };
    });
    this.rt.emit([`property:${o.propertyId}`], 'room.status', { roomId: o.roomId, number: out.room.number, hkStatus: 'DIRTY', by: user.fullName });
    return { freedNights: out.freedNights };
  }

  /** Phiếu báo hỏng đang mở; overdue = đã quá ngày dự kiến xong mà chưa trả phòng về hoạt động */
  async listOutOfOrder(propertyId: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    const rows = await this.prisma.roomOutOfOrder.findMany({ where: { propertyId, releasedAt: null }, orderBy: { fromDate: 'asc' } });
    return rows.map((o) => ({ ...o, overdue: !!prop && o.toDate <= prop.businessDate }));
  }

  /** Phòng hỏng quá hạn sửa và phòng tạm ngừng quá ngày dự kiến (chuông nhắc quản lý, kỹ thuật) */
  async overdueMaintenance(propertyId: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!prop) return [];
    const [ooo, oos] = await Promise.all([
      this.prisma.roomOutOfOrder.findMany({ where: { propertyId, releasedAt: null, toDate: { lte: prop.businessDate } }, select: { id: true, roomId: true, toDate: true, reason: true, ticketRef: true } }),
      this.prisma.room.findMany({ where: { propertyId, hkStatus: S.OUT_OF_SERVICE, oosUntil: { lt: prop.businessDate } }, select: { id: true, number: true, oosUntil: true, oosReason: true } }),
    ]);
    const nums = new Map((await this.prisma.room.findMany({ where: { id: { in: ooo.map((o) => o.roomId) } }, select: { id: true, number: true } })).map((r) => [r.id, r.number]));
    return [
      ...ooo.map((o) => ({ kind: 'OOO' as const, id: o.id, room: nums.get(o.roomId) ?? '?', due: fromDbDate(o.toDate), reason: o.reason, ticketRef: o.ticketRef })),
      ...oos.map((r) => ({ kind: 'OOS' as const, id: r.id, room: r.number, due: r.oosUntil ? fromDbDate(r.oosUntil) : null, reason: r.oosReason, ticketRef: null })),
    ];
  }
}

/** Có vai trò buồng phòng tại cơ sở (gán trực tiếp hoặc qua chức danh, ở cơ sở hoặc toàn chuỗi); quản trị không tính */
function isHkStaff(u: AuthUser, propertyId: string) {
  return u.roles.some((r) => r.role === Role.HOUSEKEEPING && (r.propertyId === propertyId || r.propertyId === null));
}
