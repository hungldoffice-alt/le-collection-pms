import { VoiceAnnouncer } from '../announcements/voice-announcer.service';
import { AutomationService } from '../automation/automation.service';
import { assertAgentCreditTx } from '../ar/ar-invoice';
import { assertCreditExposureTx } from '../ar/credit-exposure';
import { assertRateFloorTx } from './rate-floor';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { FolioStatus, HousekeepingStatus, PaymentMethod, ReservationStatus, BillingRoute, Gender, IdDocType, Role } from '@lc/db';
import { nightsBetween, toDbDate, fromDbDate, hasRooms, type IsoDate, pickAttribution, checkinIdGuard, missingIdNames } from '@lc/shared';
import { randomBytes } from 'crypto';
import { IncidentsService } from '../incidents/incidents.service';
import { SmartLockService } from '../smart-lock/smart-lock.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { OwnersService } from '../owners/owners.service';
import { assertGroupFocTx } from '../common/group-foc';
import { channelClosureCheckTx } from '../common/channel-closure';
import { attachAffiliateTx } from '../common/affiliate-attach';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService, lockFoliosTx } from '../folio/folio.service';
import { routeFolioTx } from '../folio/routing';
import { dayUseKey, pendingStayNights, postStayNightTx, stayNightInclude, sumPending } from './stay-night';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { CreateReservationDto } from './dto';
import { InventoryService } from './inventory.service';
import { chargeFee, quoteFee, type FeeKind } from './cancel-fee';
import { can, hasPerm, type AuthUser } from '../auth/auth.types';
import { assertPlan, planNightlyRates, stayNights } from '../rates/pricing';
import { shadowObserve } from '../common/shadow-run';
import { promoNightly, resolvePromotions } from '../rates/promotions';
import { redeemWinbackTx, resolveWinbackTx } from '../common/winback-redeem';
import { resolveSourceFx } from './source-fx';
import { checkRestrictions } from '../revenue/restrictions';
import { heldRoomWarnings } from '../room-holds/allotment';
import { findGuestMatchTx } from '../guests/identity';
import { assertPromoIdentityTx, recheckPromoAtCheckInTx } from '../rates/promo-identity';
import { DEFAULT_TENTATIVE_REASON, defaultOptionUntil, isStaffTentative, latestOption, tentativeAutoRelease } from '../common/tentative';

/** "24/12, 25/12" cho câu báo */
const nightList = (nights: { date: string }[]) => nights.map((n) => `${n.date.slice(8, 10)}/${n.date.slice(5, 7)}`).join(', ');
const SHORT: Record<string, string> = { LE_BOUTIQUE: 'BTQ', LE_GARDEN: 'GDN', LE_LODGE: 'LDG', LE_JARDIN: 'JRD', LE_HARMONY: 'HMN' };

/** Trạng thái buồng được phép giao cho khách khi nhận phòng */
export const READY_FOR_ARRIVAL: HousekeepingStatus[] = [HousekeepingStatus.CLEAN, HousekeepingStatus.INSPECTED];
const HK_VI: Record<HousekeepingStatus, string> = { CLEAN: 'Sạch', INSPECTED: 'Đã kiểm tra', DIRTY: 'Bẩn', CLEANING: 'Đang dọn', OUT_OF_ORDER: 'Hỏng', OUT_OF_SERVICE: 'Tạm ngưng' };

@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly folio: FolioService,
    private readonly rt: RealtimeGateway,
    private readonly locks: SmartLockService,
    private readonly incidents: IncidentsService,
    private readonly owners: OwnersService,
    @Optional() private readonly voice?: VoiceAnnouncer,
    @Optional() private readonly automation?: AutomationService,
  ) {}

  async create(dto: CreateReservationDto, actor?: string, user?: AuthUser) {
    const out = await this.prisma.serializable((tx) => this.createTx(tx, dto, { actor, user }));
    // Phase 124: quy tắc tự động của cơ sở (sau commit, không làm hỏng thao tác)
    if (out?.id && out.status !== ReservationStatus.CANCELLED) this.automation?.fire('RESERVATION_CREATED', dto.propertyId, out.id);
    return out;
  }

  /**
   * Tạo đặt phòng trong transaction SERIALIZABLE có sẵn. status TENTATIVE + holdExpiresAt dùng cho giữ phòng online.
   */
  async createTx(tx: Tx, dto: CreateReservationDto, opts: { actor?: string; status?: ReservationStatus; holdExpiresAt?: Date; sales?: { agentId: string; contractId: string; agentRef?: string }; event?: { eventId: string; agentId?: string | null; billingRoute?: BillingRoute }; guestId?: string; copiedFromId?: string; agentId?: string; user?: AuthUser; contractNightly?: Map<string, { night: IsoDate; rate: bigint }[]> } = {}) {
    const actor = opts.actor;
    nightsBetween(dto.checkIn, dto.checkOut); // kiểm tra ngày
    if (new Set(dto.rooms.map((r) => r.roomId)).size !== dto.rooms.length) throw new BadRequestException('Một phòng được chọn hai lần');
    const prop = await tx.property.findUnique({ where: { id: dto.propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở ' + dto.propertyId);
    if (!hasRooms(prop.kind)) throw new BadRequestException('Cơ sở này không có phòng lưu trú');
    if (prop.status === 'CLOSED') throw new BadRequestException('Cơ sở đã đóng, không nhận đặt phòng mới');
    if (dto.checkIn < fromDbDate(prop.businessDate)) throw new BadRequestException('Ngày đến trước ngày kinh doanh hiện tại của cơ sở');
    if (dto.walkIn && dto.checkIn !== fromDbDate(prop.businessDate)) throw new BadRequestException(`Khách vãng lai phải đến đúng ngày kinh doanh ${fromDbDate(prop.businessDate)}`);
    // Phòng loại Nội bộ (không mở bán) chỉ đặt dạng Nội bộ / Khách mời: giá 0, quyền FO.RES.HOUSE_USE, có lý do
    const houseUse = dto.houseUse === true;
    const picked = await tx.room.findMany({ where: { id: { in: dto.rooms.map((r) => r.roomId) }, propertyId: prop.id }, select: { number: true, roomType: { select: { isSellable: true } } } });
    const internal = picked.filter((r) => !r.roomType.isSellable).map((r) => r.number);
    if (internal.length && !houseUse) throw new BadRequestException(`Phòng ${internal.join(', ')} thuộc loại Nội bộ, không mở bán. Chỉ đặt dạng Nội bộ / Khách mời.`);
    if (houseUse) {
      if (opts.sales || opts.event || opts.holdExpiresAt) throw new BadRequestException('Đặt phòng Nội bộ / Khách mời không đi qua hợp đồng, sự kiện hay đặt trực tuyến');
      if (!opts.user || !hasPerm(opts.user, 'FO.RES.HOUSE_USE', prop.id)) throw new ForbiddenException('Cần quyền đặt phòng Nội bộ / Khách mời (FO.RES.HOUSE_USE)');
      if ((dto.houseUseReason ?? '').trim().length < 3) throw new BadRequestException('Nhập lý do đặt phòng Nội bộ / Khách mời (ai ở, vì sao)');
      if (dto.rooms.some((r) => (r.ratePerNight !== undefined && BigInt(r.ratePerNight) !== 0n) || (r.extraBedRate !== undefined && BigInt(r.extraBedRate) !== 0n))) throw new BadRequestException('Đặt phòng Nội bộ / Khách mời có giá 0');
    }
    // Phase 41: chủ sở hữu tự ở = Nội bộ + hợp đồng chủ: kiểm hạn mức đêm miễn phí, ngày cấm, đúng phòng của chủ
    if (dto.ownerContractId) {
      if (!houseUse) throw new BadRequestException('Chủ sở hữu tự ở phải đặt dạng Nội bộ (giá 0)');
      await this.owners.assertOwnerStayTx(tx, { contractId: dto.ownerContractId, propertyId: prop.id, roomIds: dto.rooms.map((r) => r.roomId), checkIn: dto.checkIn as IsoDate, checkOut: dto.checkOut as IsoDate });
    }
    // Phase 89: đối tác đang khoá tín dụng (nợ quá hạn > AR_CREDIT_HOLD_DAYS) không nhận đặt phòng trả sau mới
    const billedAgent = opts.sales?.agentId ?? opts.event?.agentId ?? opts.agentId;
    if (billedAgent && !houseUse) await assertAgentCreditTx(tx, billedAgent, fromDbDate(prop.businessDate), 'nhận đặt phòng trả sau mới');
    // Chờ xác nhận do nhân viên tạo: giữ phòng đến hạn giữ chỗ (option date), có lý do
    const tentative = dto.tentative === true && !opts.status ? tentativeFields(dto) : null;
    const channel = dto.channel ?? (houseUse ? (dto.ownerContractId ? 'Chủ sở hữu' : 'Nội bộ') : 'DIRECT');
    const plan = dto.ratePlanId && !houseUse ? await assertPlan(tx, dto.ratePlanId, prop.id) : null;
    // Phase 33: mã khuyến mãi chỉ áp vào giá hệ thống (mã giá / giá gốc), không áp cho giá nhập tay, hợp đồng, sự kiện, Nội bộ
    if (dto.promoCodes?.length) {
      if (houseUse || opts.sales || opts.event) throw new BadRequestException('Đặt phòng Nội bộ, theo hợp đồng hoặc sự kiện không áp mã khuyến mãi');
      if (dto.rooms.some((r) => r.ratePerNight !== undefined)) throw new BadRequestException('Giá nhập tay không áp mã khuyến mãi: bỏ giá tay hoặc bỏ mã');
    }
    // Phase 168: mã mời quay lại (WBxxxxxx) chỉ cho kênh trực tiếp, đổi sang mã khuyến mãi của chương trình rồi áp như mã thường
    const winback = dto.promoCodes?.length ? await resolveWinbackTx(tx, { propertyId: prop.id, codes: dto.promoCodes, channel, agentId: billedAgent }) : null;
    const promoCodes = winback ? winback.codes : dto.promoCodes;
    const promos = promoCodes?.length ? await resolvePromotions(tx, prop.id, promoCodes, stayNights(dto.checkIn, dto.checkOut)) : [];
    const fx = await resolveSourceFx(tx, prop.businessDate, { sourceCurrency: dto.sourceCurrency, sourceAmount: dto.sourceAmount, sourceExchangeRate: dto.sourceExchangeRate });
    // Phase 37: giới hạn bán (ngừng bán, CTA, CTD, MinLOS, MaxLOS) là bắt buộc. Kênh online / không đăng nhập: từ chối.
    // Lễ tân: chỉ quản lý (FO.RES.RESTRICTION) nhận được, kèm lý do. Hợp đồng đại lý, khối sự kiện, Nội bộ không áp.
    let restrictionHits: { roomType: string; code: string; message: string }[] = [];
    if (!houseUse && !opts.sales && !opts.event) {
      const types = await tx.room.findMany({ where: { id: { in: dto.rooms.map((r) => r.roomId) }, propertyId: prop.id }, select: { roomTypeId: true, roomType: { select: { code: true } } } });
      const uniq = new Map(types.map((t) => [t.roomTypeId, t.roomType.code]));
      for (const [typeId, typeCode] of uniq) for (const w of await checkRestrictions(tx, typeId, dto.checkIn as IsoDate, dto.checkOut as IsoDate)) restrictionHits.push({ roomType: typeCode, code: w.code, message: w.message });
      // Phòng đang giữ cho đối tác (allotment, mua đứt, cam kết) hoặc đoàn: bán thẳng lấn vào cũng cần quản lý duyệt, kèm lý do
      const need = new Map([...uniq.keys()].map((t) => [t, types.filter((x) => x.roomTypeId === t).length]));
      for (const w of await heldRoomWarnings(tx, prop.id, need, dto.checkIn as IsoDate, dto.checkOut as IsoDate)) restrictionHits.push({ roomType: uniq.get(w.roomTypeId)!, code: w.code, message: w.message });
      if (restrictionHits.length) {
        const msg = restrictionHits.map((h) => `${h.roomType}: ${h.message}`).join('; ');
        if (!opts.user || !hasPerm(opts.user, 'FO.RES.RESTRICTION', prop.id)) throw new ConflictException(`Vi phạm giới hạn bán (${msg}). Chọn ngày, hạng khác hoặc nhờ quản lý duyệt.`);
        if ((dto.restrictionOverrideReason ?? '').trim().length < 5) throw new BadRequestException(`Vi phạm giới hạn bán (${msg}): nhập lý do bỏ qua (tối thiểu 5 ký tự)`);
      }
    } else restrictionHits = [];
    const segment = dto.segment ?? (await tx.bookingSource.findUnique({ where: { propertyId_name: { propertyId: prop.id, name: channel } }, select: { defaultSegment: true } }))?.defaultSegment ?? undefined;
    // Phase 117: kênh đang đóng / hạn chế vì công suất cao: nhận được khi có lý do (OTA đã bán trước khi đóng), đánh dấu lọt kênh
    const closure = houseUse ? null : await channelClosureCheckTx(tx, { propertyId: prop.id, channel, checkIn: dto.checkIn as IsoDate, checkOut: dto.checkOut as IsoDate, reason: dto.channelClosureReason });

    {
      await this.inventory.lockRooms(tx, dto.rooms.map((r) => r.roomId));
      if (dto.walkIn) {
        // khách vãng lai vào ở ngay: chỉ giao phòng đã sạch
        const dirty = await tx.room.findMany({ where: { id: { in: dto.rooms.map((r) => r.roomId) }, hkStatus: { notIn: READY_FOR_ARRIVAL } }, select: { number: true, hkStatus: true } });
        if (dirty.length) throw new ConflictException(`Phòng ${dirty.map((r) => `${r.number} (${HK_VI[r.hkStatus]})`).join(', ')} chưa sạch. Chọn phòng sạch cho khách vãng lai.`);
      }
      const existingId = opts.guestId ?? dto.guestId;
      const doc = { ...guestDoc(dto.guest), ...(dto.guest.idNumber && actor ? { idVerifiedBy: actor } : {}) };
      if (doc.idType === 'CCCD' && doc.idNumber && !/^\d{12}$/.test(doc.idNumber)) throw new BadRequestException('Số CCCD phải đủ 12 chữ số');
      let found = existingId ? await tx.guest.findUnique({ where: { id: existingId } }) : null;
      if (existingId && !found) throw new NotFoundException('Không có hồ sơ khách');
      // Phase 112: chưa chọn hồ sơ thì tìm hồ sơ cũ của cùng một người (số giấy tờ, email/điện thoại kèm họ tên, họ tên kèm ngày sinh).
      // Chỉ dùng lại khi khớp chắc chắn; email/điện thoại của đại lý mà khác tên khách thì không gộp.
      let autoMatch: Awaited<ReturnType<typeof findGuestMatchTx>> = null;
      if (!existingId) {
        const m = await findGuestMatchTx(tx, { fullName: dto.guest.fullName, phone: dto.guest.phone, email: dto.guest.email, idNumber: doc.idNumber, dateOfBirth: dto.guest.dateOfBirth });
        if (m?.auto) (found = m.guest), (autoMatch = m);
      }
      if (found?.mergedIntoId) found = await tx.guest.findUniqueOrThrow({ where: { id: found.mergedIntoId } });
      if (found?.anonymizedAt) throw new ConflictException('Hồ sơ khách đã được ẩn danh, tạo hồ sơ mới');
      if (found && doc.idNumber && found.idNumber && found.idNumber.toUpperCase() !== doc.idNumber) {
        throw new ConflictException('Số giấy tờ vừa quét khác số trên hồ sơ khách đã chọn. Kiểm tra lại khách, hoặc bỏ chọn hồ sơ cũ để tạo hồ sơ mới.');
      }
      const guest = found
        ? // Hồ sơ cũ: chỉ điền các ô còn trống, không ghi đè thông tin đã có
          await tx.guest.update({ where: { id: found.id }, data: fillEmpty(found, { ...doc, phone: dto.guest.phone, email: dto.guest.email, nationality: dto.guest.nationality?.toUpperCase() }) })
        : await tx.guest.create({ data: { fullName: dto.guest.fullName, phone: dto.guest.phone, email: dto.guest.email, nationality: dto.guest.nationality?.toUpperCase(), ...doc } });
      if (autoMatch) await this.audit.log(tx, { actor, propertyId: prop.id, action: 'guest.auto_match', entity: 'guest', entityId: guest.id, after: { reasons: autoMatch.reasons, score: autoMatch.score, context: 'reservation' } });
      const code = `${SHORT[prop.id] ?? 'LC'}-${randomBytes(4).toString('hex').toUpperCase()}`;
      const res = await tx.reservation.create({
        data: {
          code,
          propertyId: prop.id,
          guestId: guest.id,
          status: opts.status ?? (dto.walkIn ? ReservationStatus.CHECKED_IN : tentative ? ReservationStatus.TENTATIVE : ReservationStatus.CONFIRMED),
          holdExpiresAt: opts.holdExpiresAt,
          ...(tentative ?? { confirmedAt: opts.status ? null : new Date(), confirmedBy: opts.status ? null : actor ?? null }),
          agentId: opts.sales?.agentId ?? opts.event?.agentId ?? opts.agentId ?? undefined,
          eventId: opts.event?.eventId,
          billingRoute: opts.event?.billingRoute,
          contractId: opts.sales?.contractId,
          agentRef: opts.sales?.agentRef,
          channel,
          segment,
          specialRequest: dto.specialRequest,
          checkIn: toDbDate(dto.checkIn),
          checkOut: toDbDate(dto.checkOut),
          adults: dto.adults ?? 2,
          children: dto.children ?? 0,
          note: dto.note,
          eta: dto.eta,
          etd: dto.etd,
          arrivalFlight: dto.arrivalFlight,
          departureFlight: dto.departureFlight,
          pickup: dto.pickup ?? false,
          dropoff: dto.dropoff ?? false,
          copiedFromId: opts.copiedFromId,
          ratePlanId: plan?.id ?? null,
          mealPlan: dto.mealPlan ?? plan?.mealPlan ?? 'RO',
          noPost: dto.noPost ?? false,
          otaCollect: dto.otaCollect ?? false,
          houseUse,
          channelLeak: closure?.leak ?? false,
          ownerContractId: dto.ownerContractId ?? null,
          promoCodes: promos.map((p) => p.code),
          ...(fx ?? {}),
          ...pickAttribution(dto),
          createdBy: actor,
        },
      });
      // Phase 157: mã khuyến mãi có giới hạn: đối chiếu số giấy tờ / số điện thoại trên mọi lần ở
      if (winback?.offers.length) await redeemWinbackTx(tx, winback.offers, { reservationId: res.id, guestId: guest.id, propertyId: prop.id, channel, actor }, this.audit);
      if (promos.length) await assertPromoIdentityTx(tx, { promos, reservationId: res.id, propertyId: prop.id, guest: { id: guest.id, phoneE164: guest.phoneE164, idNumberNorm: guest.idNumberNorm }, actor });
      const promoLog: { room: string; nights: number; base: string; rate: string; floorApplied: boolean }[] = [];
      for (const line of dto.rooms) {
        const room = await tx.room.findFirst({ where: { id: line.roomId, propertyId: prop.id }, include: { roomType: true } });
        if (!room) throw new NotFoundException('Không tìm thấy phòng trong cơ sở này');
        const extraBeds = line.extraBeds ?? 0;
        // Giá nhập tay thấp hơn giá sàn của hạng: quản lý duyệt, có lý do (giá hợp đồng đại lý / sự kiện không áp sàn)
        if (!houseUse && line.ratePerNight !== undefined && !opts.sales && !opts.event) await assertRateFloorTx(tx, this.audit, { propertyId: prop.id, roomTypeId: room.roomTypeId, rate: BigInt(line.ratePerNight), user: opts.user, actor: opts.actor, reason: dto.rateFloorReason, reservationId: res.id, context: 'create' });
        // Có mã giá và không nhập giá tay: giá từng đêm theo mùa của mã giá
        let nightly: { night: IsoDate; rate: bigint }[] | null = plan && line.ratePerNight === undefined ? await planNightlyRates(tx, plan.id, room.roomTypeId, stayNights(dto.checkIn, dto.checkOut)) : null;
        // Phase 104: bộ tính giá mới (nếu đã đăng ký và bật SHADOW_RUN_ENGINES) chạy song song, chỉ ghi chênh lệch
        if (nightly && plan) shadowObserve('pricing', { ratePlanId: plan.id, roomTypeId: room.roomTypeId, nights: stayNights(dto.checkIn, dto.checkOut) }, nightly);
        // Phase 74: giá hợp đồng theo mùa (giá từng đêm do SalesService tính sẵn theo hạng phòng)
        const cn = opts.sales ? opts.contractNightly?.get(room.roomTypeId) : undefined;
        if (cn?.length) nightly = cn;
        if (promos.length) {
          const base = nightly ?? stayNights(dto.checkIn, dto.checkOut).map((night) => ({ night, rate: room.roomType.baseRate }));
          const after = promoNightly(base, promos, room.roomType.minRate);
          promoLog.push({ room: room.number, nights: after.length, base: base.reduce((a, n) => a + n.rate, 0n).toString(), rate: after.reduce((a, n) => a + n.rate, 0n).toString(), floorApplied: after.some((n) => n.floorApplied) });
          nightly = after.map((n) => ({ night: n.night, rate: n.rate }));
        }
        const rr = await tx.reservationRoom.create({
          data: {
            reservationId: res.id, roomId: room.id,
            ratePerNight: houseUse ? 0n : line.ratePerNight !== undefined ? BigInt(line.ratePerNight) : nightly?.length ? nightly[0].rate : room.roomType.baseRate,
            extraBeds,
            extraBedRate: extraBeds && !houseUse ? (line.extraBedRate !== undefined ? BigInt(line.extraBedRate) : room.roomType.extraBedRate) : 0n,
          },
        });
        if (nightly?.length) await tx.reservationNightRate.createMany({ data: nightly.map((n) => ({ reservationRoomId: rr.id, night: toDbDate(n.night), rate: n.rate })) });
        await this.inventory.hold(tx, { propertyId: prop.id, roomId: room.id, reservationRoomId: rr.id, checkIn: dto.checkIn, checkOut: dto.checkOut });
      }
      await tx.folio.create({ data: { propertyId: prop.id, reservationId: res.id, label: 'Khách' } });
      // Phase 146: đối tác có hạn mức: dư nợ tổng (công nợ + khách đang ở + đặt phòng sắp tới, gồm đặt phòng này) không vượt hạn mức
      if (billedAgent && !houseUse && (res.status === ReservationStatus.CONFIRMED || res.status === ReservationStatus.CHECKED_IN)) await assertCreditExposureTx(tx, billedAgent);
      // Phase 134: mã giới thiệu của cộng tác viên → hoa hồng chờ ghi nhận
      await attachAffiliateTx(tx, this.audit, { reservationId: res.id, propertyId: prop.id, referralCode: res.referralCode, agentId: res.agentId, houseUse, actor });
      await this.audit.log(tx, { actor, propertyId: prop.id, action: 'reservation.create', entity: 'reservation', entityId: res.id, after: { code, checkIn: dto.checkIn, checkOut: dto.checkOut, rooms: dto.rooms, walkIn: dto.walkIn ?? false } });
      if (closure?.leak) await this.audit.log(tx, { actor, propertyId: prop.id, action: 'reservation.channel_leak', entity: 'reservation', entityId: res.id, after: { code, channel, nights: closure.list, reason: closure.reason, closures: closure.closures }, sensitive: true });
      if (restrictionHits.length) await this.audit.log(tx, { actor, propertyId: prop.id, action: 'reservation.restriction_override', entity: 'reservation', entityId: res.id, after: { code, hits: restrictionHits, reason: dto.restrictionOverrideReason!.trim() }, sensitive: true });
      if (promos.length) await this.audit.log(tx, { actor, propertyId: prop.id, action: 'reservation.promo', entity: 'reservation', entityId: res.id, after: { code, promos: promos.map((p) => ({ code: p.code, stackable: p.stackable, priority: p.priority })), rooms: promoLog } });
      if (houseUse) await this.audit.log(tx, { actor, propertyId: prop.id, action: 'reservation.house_use', entity: 'reservation', entityId: res.id, after: { code, rooms: picked.map((r) => r.number), checkIn: dto.checkIn, checkOut: dto.checkOut, reason: dto.houseUseReason!.trim() }, sensitive: true });
      return tx.reservation.findUniqueOrThrow({ where: { id: res.id }, include: { guest: true, rooms: { include: { room: { select: { number: true, kind: true } } } }, folios: true } });
    }
  }

  /** Phí huỷ / không đến theo chính sách, tính theo ngày kinh doanh hiện tại */
  async feeQuote(id: string, kind: FeeKind) {
    const res = await this.prisma.reservation.findUnique({ where: { id }, include: { property: true } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    const q = await quoteFee(this.prisma as unknown as Tx, id, kind, fromDbDate(res.property.businessDate));
    return { ...q, amount: q.amount.toString() };
  }

  /** Xác nhận đặt phòng chờ xác nhận (TENTATIVE do nhân viên tạo) → CONFIRMED. Kiểm tra lại hạn mức tín dụng của đối tác trả sau. */
  async confirmTentative(id: string, actor?: string, note?: string) {
    return this.prisma.serializable(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: true } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      const r = await tx.reservation.findUniqueOrThrow({ where: { id } });
      if (r.status === ReservationStatus.CONFIRMED) return r;
      if (r.status !== ReservationStatus.TENTATIVE) throw new ConflictException(`Không xác nhận được đặt phòng ở trạng thái ${r.status}`);
      if (r.holdExpiresAt) throw new ConflictException('Đây là giữ phòng online / chờ cọc 15 phút: đặt phòng tự xác nhận khi khách điền thông tin hoặc tiền cọc về');
      if (r.agentId && !r.houseUse) await assertCreditExposureTx(tx, r.agentId);
      const now = new Date();
      const out = await tx.reservation.update({ where: { id }, data: { status: ReservationStatus.CONFIRMED, optionUntil: null, confirmedAt: now, confirmedBy: actor ?? null } });
      await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'reservation.confirm', entity: 'reservation', entityId: id, before: { status: r.status, optionUntil: r.optionUntil, reason: r.tentativeReason }, after: { status: out.status, via: 'manual', ...(note?.trim() ? { note: note.trim() } : {}) } });
      return out;
    });
  }

  /** Đổi hạn giữ chỗ (gia hạn hoặc rút ngắn) của đặt phòng chờ xác nhận */
  async setTentativeOption(id: string, optionUntil: string, reason: string | undefined, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM reservations WHERE id = ${id}::uuid FOR UPDATE`;
      if (!row) throw new NotFoundException('Không có đặt phòng');
      const r = await tx.reservation.findUniqueOrThrow({ where: { id } });
      if (!isStaffTentative(r)) throw new ConflictException('Chỉ đổi hạn giữ chỗ cho đặt phòng đang chờ xác nhận');
      const until = new Date(optionUntil);
      if (Number.isNaN(until.getTime()) || until.getTime() <= Date.now() + 60_000) throw new BadRequestException('Hạn giữ chỗ phải sau thời điểm hiện tại');
      if (until > latestOption(fromDbDate(r.checkIn))) throw new BadRequestException('Hạn giữ chỗ không được muộn hơn 23:59 ngày đến');
      const tentativeReason = reason?.trim() || r.tentativeReason;
      const out = await tx.reservation.update({ where: { id }, data: { optionUntil: until, tentativeReason } });
      await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'reservation.option_change', entity: 'reservation', entityId: id, before: { optionUntil: r.optionUntil, reason: r.tentativeReason }, after: { optionUntil: until, reason: tentativeReason } });
      return out;
    });
  }

  /**
   * Chỉ chạy khi bật TENTATIVE_AUTO_RELEASE=true (mặc định tắt: quá hạn chỉ cảnh báo trên đặt phòng, danh sách Chờ xác nhận, Night Audit).
   * Nhả các đặt phòng chờ xác nhận quá hạn giữ chỗ: huỷ, trả phòng (không thu phí). Đã có tiền trên folio thì xác nhận thay vì huỷ.
   */
  async releaseExpiredTentatives(now = new Date(), force = false) {
    if (!force && !tentativeAutoRelease()) return 0;
    const due = await this.prisma.reservation.findMany({ where: { status: ReservationStatus.TENTATIVE, holdExpiresAt: null, optionUntil: { lt: now } }, select: { id: true }, take: 200 });
    let n = 0;
    for (const d of due) {
      const done = await this.prisma.serializable(async (tx) => {
        const res = await tx.reservation.findUnique({ where: { id: d.id }, include: { rooms: true } });
        if (!res) return false;
        await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
        const r = await tx.reservation.findUniqueOrThrow({ where: { id: d.id } });
        if (!isStaffTentative(r) || !r.optionUntil || r.optionUntil >= now) return false;
        const paid = await tx.payment.aggregate({ where: { folio: { reservationId: r.id } }, _sum: { amount: true } });
        if ((paid._sum.amount ?? 0n) > 0n) {
          await tx.reservation.update({ where: { id: r.id }, data: { status: ReservationStatus.CONFIRMED, optionUntil: null, confirmedAt: now, confirmedBy: 'system' } });
          await this.audit.log(tx, { actor: 'system', propertyId: r.propertyId, action: 'reservation.confirm', entity: 'reservation', entityId: r.id, before: { status: r.status, optionUntil: r.optionUntil }, after: { status: 'CONFIRMED', via: 'expiry_with_payment' } });
          return true;
        }
        const freed = await this.inventory.release(tx, res.rooms.map((x) => x.id));
        const reason = `Quá hạn giữ chỗ, chưa xác nhận (${r.tentativeReason ?? DEFAULT_TENTATIVE_REASON})`;
        const cancelNo = `${r.code}-X${randomBytes(2).toString('hex').toUpperCase()}`;
        await tx.reservation.update({ where: { id: r.id }, data: { status: ReservationStatus.CANCELLED, cancelReason: reason, cancelNo, cancelledAt: now, cancelledBy: 'system' } });
        await this.locks.revokeTx(tx, r.id, 'system', 'cancel');
        await this.audit.log(tx, { actor: 'system', propertyId: r.propertyId, action: 'reservation.option_expired', entity: 'reservation', entityId: r.id, before: { status: r.status, optionUntil: r.optionUntil }, after: { status: 'CANCELLED', reason, cancelNo, freedNights: freed } });
        return true;
      });
      if (done) n++;
    }
    return n;
  }

  async cancel(id: string, reason: string, actor?: string, fee?: { feeAmount?: string; user?: AuthUser; forceMajeureEventId?: string }) {
    return this.prisma.serializable(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: true } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      const prop = fee?.feeAmount !== undefined ? await lockPropertyShared(tx, res.propertyId) : null;
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      if (res.status === ReservationStatus.CANCELLED) return res;
      if (res.status === ReservationStatus.CHECKED_IN || res.status === ReservationStatus.CHECKED_OUT) throw new ConflictException('Khách đã nhận phòng, không huỷ được; dùng trả phòng sớm');
      const freed = await this.inventory.release(tx, res.rooms.map((r) => r.id));
      const cancelNo = `${res.code}-X${randomBytes(2).toString('hex').toUpperCase()}`;
      const charged = prop ? await chargeFee(tx, this.folio, { reservationId: id, code: res.code, property: prop, kind: 'CANCEL', feeAmount: fee!.feeAmount, user: fee!.user, actor, forceMajeureEventId: fee!.forceMajeureEventId, reason }) : null;
      const out = await tx.reservation.update({ where: { id }, data: { status: ReservationStatus.CANCELLED, cancelReason: reason, cancelNo, cancelledAt: new Date(), cancelledBy: actor ?? null } });
      await this.locks.revokeTx(tx, id, actor, 'cancel');
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.cancel', entity: 'reservation', entityId: id, before: { status: res.status }, after: { status: out.status, reason, cancelNo, freedNights: freed, ...(charged ? { fee: charged.charged.toString(), policyFee: charged.amount.toString(), policy: charged.policy } : {}) }, sensitive: true });
      return out;
    });
  }

  /** Nhận phòng: chỉ đúng ngày đến (theo ngày kinh doanh của cơ sở). */
  async checkIn(id: string, actor?: string, opt: { user?: AuthUser; dirtyReason?: string; idReason?: string } = {}) {
    const out = await this.checkInTx(id, actor, opt);
    this.automation?.fire('RESERVATION_CHECKED_IN', out.propertyId, id);
    return out;
  }

  private async checkInTx(id: string, actor?: string, opt: { user?: AuthUser; dirtyReason?: string; idReason?: string } = {}) {
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: { include: { room: { select: { number: true, hkStatus: true } } } } } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      const prop = await lockPropertyShared(tx, res.propertyId);
      if (res.status === ReservationStatus.TENTATIVE) throw new ConflictException({ statusCode: 409, code: 'RES_TENTATIVE', message: 'Đặt phòng đang chờ xác nhận: bấm Xác nhận đặt phòng trước khi nhận phòng' });
      if (res.status !== ReservationStatus.CONFIRMED) throw new ConflictException(`Không nhận phòng được ở trạng thái ${res.status}`);
      if (res.overbooked || !res.rooms.length) throw new ConflictException('Chưa xếp phòng cho đặt phòng này (bán vượt). Xếp phòng trống, hoặc chuyển khách sang cơ sở khác.');
      if (fromDbDate(res.checkIn) !== fromDbDate(prop.businessDate)) throw new ConflictException(`Ngày đến ${fromDbDate(res.checkIn)} khác ngày kinh doanh ${fromDbDate(prop.businessDate)}`);
      // Chỉ giao phòng đã sạch (Sạch hoặc Đã kiểm tra). Phòng chưa sạch: báo buồng phòng dọn xong, hoặc đổi sang phòng sạch.
      const notReady = res.rooms.filter((r) => !READY_FOR_ARRIVAL.includes(r.room.hkStatus));
      const list = notReady.map((r) => `${r.room.number} (${HK_VI[r.room.hkStatus]})`).join(', ');
      if (notReady.length) {
        const blocked = notReady.filter((r) => r.room.hkStatus === HousekeepingStatus.OUT_OF_ORDER || r.room.hkStatus === HousekeepingStatus.OUT_OF_SERVICE);
        if (blocked.length) throw new ConflictException(`Phòng đang hỏng hoặc tạm ngưng: ${blocked.map((r) => r.room.number).join(', ')}. Đổi sang phòng khác trước khi nhận phòng.`);
        const reason = opt.dirtyReason?.trim();
        if (!reason) throw new ConflictException(`Phòng ${list} chưa sạch. Báo buồng phòng dọn hoặc đổi phòng khác.`);
        if (reason.length < 5) throw new BadRequestException('Ghi rõ lý do cho nhận phòng chưa sạch (ít nhất 5 ký tự)');
        if (!opt.user || !hasPerm(opt.user, 'FO.CHECKIN.DIRTY', res.propertyId)) throw new ForbiddenException('Chỉ quản lý ca được cho nhận phòng khi phòng chưa sạch');
      }
      // Rà giao diện 13/12: số giấy tờ của khách chính và người ở cùng. CHECKIN_ID_GUARD=warn (mặc định) cho nhận và ghi nhật ký;
      // on = chặn, quản lý ca (FO.CHECKIN.DIRTY) ghi lý do để cho nhận; off = không kiểm
      const idMode = checkinIdGuard(process.env.CHECKIN_ID_GUARD);
      let missingIds: string[] = [];
      if (idMode !== 'off') {
        const g = await tx.guest.findUniqueOrThrow({ where: { id: res.guestId }, select: { fullName: true, idNumber: true } });
        const occ = await tx.stayOccupant.findMany({ where: { reservationId: id }, select: { fullName: true, idNumber: true, leftAt: true }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] });
        missingIds = missingIdNames(g, occ);
        if (missingIds.length && idMode === 'on') {
          const why = opt.idReason?.trim();
          if (!why) throw new ConflictException({ statusCode: 409, code: 'CHECKIN_ID_MISSING', message: `Thiếu số giấy tờ của: ${missingIds.join(', ')}. Nhập ở mục Người ở trước khi nhận phòng.`, missing: missingIds });
          if (why.length < 5) throw new BadRequestException('Ghi rõ lý do cho nhận phòng khi thiếu giấy tờ (ít nhất 5 ký tự)');
          if (!opt.user || !hasPerm(opt.user, 'FO.CHECKIN.DIRTY', res.propertyId)) throw new ForbiddenException('Chỉ quản lý ca được cho nhận phòng khi khách còn thiếu giấy tờ');
        }
      }
      const out = await tx.reservation.update({ where: { id }, data: { status: ReservationStatus.CHECKED_IN } });
      await this.locks.issueTx(tx, id, actor, 'check_in');
      if (missingIds.length) await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.check_in_missing_id', entity: 'reservation', entityId: id, after: { code: res.code, people: missingIds.length, mode: idMode, ...(opt.idReason?.trim() ? { reason: opt.idReason.trim() } : {}) }, sensitive: true });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.check_in', entity: 'reservation', entityId: id, before: { status: res.status }, after: { status: out.status, ...(notReady.length ? { dirtyRooms: list, dirtyReason: opt.dirtyReason } : {}) }, sensitive: notReady.length > 0 });
      // Phase 157: kiểm lại mã khuyến mãi có giới hạn bằng giấy tờ đã xác minh (không chặn nhận phòng, báo quản lý)
      const promoFlags = await recheckPromoAtCheckInTx(tx, id);
      if (promoFlags.length) await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'promo.identity_flag', entity: 'reservation', entityId: id, after: { code: res.code, flags: promoFlags }, sensitive: true });
      if (notReady.length) await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.check_in_dirty', entity: 'reservation', entityId: id, after: { rooms: list, reason: opt.dirtyReason }, sensitive: true });
      return out;
    });
  }

  /**
   * Trả phòng: folio phải hết số dư. Trả sớm thì nhả các đêm từ ngày kinh doanh hiện tại trở đi.
   * Phòng chuyển sang DIRTY để buồng phòng dọn.
   */
  async checkOut(id: string, actor?: string, payments: { folioId: string; method: PaymentMethod; amount: string; reference?: string; agentId?: string; voucherCode?: string }[] = [], ackOpenIncidents = false, waiveRoomNightReason?: string) {
    const out = await this.checkOutTx(id, actor, payments, ackOpenIncidents, waiveRoomNightReason);
    this.automation?.fire('RESERVATION_CHECKED_OUT', out.reservation.propertyId, id);
    // Báo ngay buồng phòng: phòng vừa trả cần dọn gấp (ưu tiên trên bảng phòng tới khi sạch)
    this.rt.emit([`property:${out.reservation.propertyId}`], 'hk.turnover', { reservationId: id, code: out.reservation.code, rooms: out.rooms });
    // loa buồng phòng (nếu bật đọc tự động): phòng vừa trả cần dọn, có khách nhận hôm nay thì báo dọn gấp
    void this.voice?.checkoutClean(out.reservation.propertyId, out.rooms);
    return out.reservation;
  }

  private async checkOutTx(id: string, actor: string | undefined, payments: { folioId: string; method: PaymentMethod; amount: string; reference?: string; agentId?: string; voucherCode?: string }[], ackOpenIncidents = false, waiveRoomNightReason?: string) {
    return this.prisma.serializable(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: true, folios: true } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      const prop = await lockPropertyShared(tx, res.propertyId);
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      if (res.status !== ReservationStatus.CHECKED_IN) throw new ConflictException(`Không trả phòng được ở trạng thái ${res.status}`);
      // Phase 30: còn sự cố chưa xử lý thì phải xem và xác nhận trước khi cho khách đi (cơ hội bù đắp dịch vụ)
      const openIncidents = await this.incidents.openFor(tx, id);
      if (openIncidents.length && !ackOpenIncidents)
        throw new ConflictException({ statusCode: 409, code: 'OPEN_INCIDENTS', message: `Khách còn ${openIncidents.length} sự cố chưa xử lý: ${openIncidents.map((i) => i.description).slice(0, 3).join('; ')}. Xử lý hoặc xác nhận trên trang đặt phòng trước khi trả phòng.`, incidents: openIncidents });
      // Phase 106: đoàn đã giảm phòng mà số đêm miễn phí (FOC) vượt điều kiện hợp đồng thì chặn quyết toán
      await assertGroupFocTx(tx, res.eventId);
      // Tiền phòng chỉ vào folio khi chạy kiểm toán đêm: khách đi trước lúc đó thì folio có thể về 0 mà chưa có tiền phòng.
      // Bắt chọn: ghi đủ / một phần (chargeRoomNights) hoặc miễn kèm lý do.
      const unposted = await pendingStayNights(tx, id, fromDbDate(prop.businessDate));
      if (unposted.length && !waiveRoomNightReason)
        throw new ConflictException({ statusCode: 409, code: 'ROOM_NIGHT_PENDING', message: `Tiền phòng đêm ${nightList(unposted)} chưa ghi (${sumPending(unposted).toLocaleString('vi-VN')} ₫). Mở đặt phòng, bấm Trả phòng để chọn thu đủ, thu một phần hoặc miễn`, nights: unposted.map((n) => ({ date: n.date, amount: n.amount.toString() })) });
      const waived = unposted.length ? { roomNightsWaived: unposted.map((n) => n.date).join(', '), waivedAmount: sumPending(unposted).toString(), waiveReason: waiveRoomNightReason } : null;
      // Phase 179: khoá folio trước khi thu và kiểm số dư: lượt thu tiền / ghi phát sinh chạy cùng lúc xong trước, hoặc bị từ chối sau khi đóng
      const locked = await lockFoliosTx(tx, res.folios.map((f) => f.id));
      // Trả phòng một bước: ghi các khoản thanh toán trước rồi mới kiểm số dư (lỗi thì huỷ toàn bộ)
      for (const p of payments) {
        if (!res.folios.some((f) => f.id === p.folioId)) throw new BadRequestException('Folio không thuộc đặt phòng này');
        const amount = BigInt(p.amount);
        if (amount === 0n) continue;
        await this.folio.payTx(tx, { folioId: p.folioId, method: p.method, amount, reference: p.reference, agentId: p.agentId, voucherCode: p.voucherCode, actor });
      }
      for (const f of res.folios) {
        if ((locked.get(f.id) ?? f.status) === FolioStatus.CLOSED) continue;
        const bal = await this.folio.balanceTx(tx, f.id);
        if (bal !== 0n) throw new ConflictException(`Folio "${f.label}" còn số dư ${bal} VND`);
      }
      const freed = await tx.roomNight.deleteMany({ where: { reservationRoomId: { in: res.rooms.map((r) => r.id) }, night: { gte: prop.businessDate } } });
      const now = new Date();
      await tx.folio.updateMany({ where: { reservationId: id, status: FolioStatus.OPEN }, data: { status: FolioStatus.CLOSED, closedAt: now } });
      await tx.room.updateMany({ where: { id: { in: res.rooms.map((r) => r.roomId) } }, data: { hkStatus: HousekeepingStatus.DIRTY, turnoverAt: now } });
      const out = await tx.reservation.update({ where: { id }, data: { status: ReservationStatus.CHECKED_OUT, checkedOutAt: now, checkedOutOn: prop.businessDate } });
      await this.locks.revokeTx(tx, id, actor, 'check_out');
      const unchecked = res.rooms.filter((r) => !r.departureCheckedAt).length;
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.check_out', entity: 'reservation', entityId: id, before: { status: res.status }, after: { status: out.status, freedNights: freed.count, payments: payments.length, ...(unchecked ? { roomsNotInspected: unchecked } : {}), ...(openIncidents.length ? { openIncidentsAcknowledged: openIncidents.length } : {}), ...(waived ?? {}) }, sensitive: !!waived });
      const numbers = (await tx.room.findMany({ where: { id: { in: res.rooms.map((r) => r.roomId) } }, select: { number: true } })).map((r) => r.number);
      return { reservation: out, rooms: numbers };
    });
  }

  /**
   * Khách trả phòng trước kiểm toán đêm: ghi tiền phòng các đêm chưa ghi vào folio để thu trong bước trả phòng.
   * FULL ghi y như kiểm toán đêm (cùng source_key nên không ghi trùng); PARTIAL ghi một khoản nhỏ hơn, bắt buộc lý do.
   */
  async chargeRoomNights(id: string, dto: { mode: 'FULL' | 'PARTIAL'; amount?: string; reason?: string }, actor?: string) {
    return this.prisma.serializable(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: { include: { room: { select: { number: true } } } }, folios: { orderBy: { createdAt: 'asc' } } } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      const prop = await lockPropertyShared(tx, res.propertyId);
      if (res.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ ghi tiền phòng khi khách đang ở');
      const locked = await lockFoliosTx(tx, res.folios.map((f) => f.id));
      const nights = await pendingStayNights(tx, id, fromDbDate(prop.businessDate));
      if (!nights.length) throw new ConflictException('Không còn đêm nào chưa ghi tiền phòng');
      const total = sumPending(nights);
      const by = actor ?? 'check-out';
      // Folio đầu tiên có thể đã đóng: ghi vào folio còn mở để khoản này không lọt khỏi bước kiểm số dư
      const guestFolio = res.folios.find((f) => (locked.get(f.id) ?? f.status) === FolioStatus.OPEN) ?? (await tx.folio.create({ data: { propertyId: res.propertyId, reservationId: id, label: 'Khách' } }));
      let charged = total;
      if (dto.mode === 'FULL') {
        for (const n of nights) {
          const r = await tx.reservation.findUniqueOrThrow({ where: { id }, include: stayNightInclude(toDbDate(n.date)) });
          await postStayNightTx(tx, this.folio, prop, r, n.date, by, guestFolio.id);
        }
      } else {
        charged = BigInt(dto.amount ?? '0');
        if (charged <= 0n || charged >= total) throw new BadRequestException(`Số tiền thu một phần phải lớn hơn 0 và nhỏ hơn ${total.toLocaleString('vi-VN')} ₫`);
        const to = await routeFolioTx(tx, id, 'ROOM', guestFolio.id);
        await this.folio.chargeTx(tx, { folioId: to.folioId, property: prop, department: 'ROOM', gross: charged, description: `${to.prefix}Phí dùng phòng ${res.rooms.map((x) => x.room.number).join(', ')} đêm ${nightList(nights)}`, sourceKey: dayUseKey(id, nights[0].date), actor: by });
      }
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.room_night_charge', entity: 'reservation', entityId: id, after: { mode: dto.mode, nights: nights.map((n) => n.date).join(', '), due: total.toString(), charged: charged.toString(), ...(dto.mode === 'PARTIAL' ? { reason: dto.reason } : {}) }, sensitive: dto.mode === 'PARTIAL' });
      return { nights: nights.map((n) => n.date), charged: charged.toString() };
    });
  }

  /**
   * Huỷ trả phòng (khách quay lại, bấm nhầm): chỉ trong cùng ngày kinh doanh đã trả phòng, chưa xuất hoá đơn cho folio.
   * Mở lại folio, giữ lại các đêm còn lại (nếu trả sớm), đưa về đang ở.
   */
  async undoCheckOut(id: string, actor?: string, reason?: string) {
    return this.prisma.serializable(async (tx) => {
      const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: true, folios: { include: { einvoices: { select: { id: true } } } } } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      const prop = await lockPropertyShared(tx, res.propertyId);
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      if (res.status !== ReservationStatus.CHECKED_OUT) throw new ConflictException('Đặt phòng chưa trả phòng');
      if (!res.checkedOutOn || fromDbDate(res.checkedOutOn) !== fromDbDate(prop.businessDate)) throw new ConflictException('Chỉ huỷ trả phòng trong ngày kinh doanh đã trả phòng');
      if (res.folios.some((f) => f.einvoices.length)) throw new ConflictException('Folio đã xuất hoá đơn điện tử: xử lý hoá đơn trước khi huỷ trả phòng');
      const bd = fromDbDate(prop.businessDate);
      const co = fromDbDate(res.checkOut);
      let held = 0;
      if (co > bd) for (const rr of res.rooms) held += (await this.inventory.hold(tx, { propertyId: res.propertyId, roomId: rr.roomId, reservationRoomId: rr.id, checkIn: bd, checkOut: co })).nights;
      await tx.folio.updateMany({ where: { reservationId: id, status: FolioStatus.CLOSED, closedAt: { gte: res.checkedOutAt ?? new Date(0) } }, data: { status: FolioStatus.OPEN, closedAt: null } });
      const out = await tx.reservation.update({ where: { id }, data: { status: ReservationStatus.CHECKED_IN, checkedOutAt: null, checkedOutOn: null } });
      await this.locks.issueTx(tx, id, actor, 'undo_check_out');
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.undo_check_out', entity: 'reservation', entityId: id, before: { status: res.status }, after: { status: out.status, reheldNights: held, ...(reason ? { reason } : {}) }, sensitive: true });
      return out;
    });
  }

  /** amounts: tổng các dòng folio đã ghi của đặt phòng, tách tiền thuần / phí phục vụ / VAT / thuế khác (trigger CSDL giữ đúng) */
  async get(id: string) {
    const r = await this.prisma.reservation.findUnique({ where: { id }, include: { guest: true, rooms: { include: { room: { select: { number: true, kind: true } } } }, folios: true, amounts: true } });
    if (!r) return r;
    const { amounts, ...rest } = r;
    const z = 0n;
    return { ...rest, amounts: amounts ?? { reservationId: r.id, subtotalVnd: z, serviceChargeVnd: z, vatVnd: z, otherTaxVnd: z, totalVnd: z, vat8NetVnd: z, vat10NetVnd: z, updatedAt: null } };
  }

  /**
   * Bảng đến/đi của một ngày: đến = check-in đúng ngày, đi = check-out đúng ngày, đang ở = qua đêm ngày đó.
   * Không có đặt giữ chỗ online (TENTATIVE) và đặt đã huỷ. Chỉ trả họ tên khách, không trả liên hệ hay giấy tờ.
   */
  async movements(propertyId: string, date?: string, user?: AuthUser) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const d = date ?? fromDbDate(prop.businessDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BadRequestException('date phải dạng YYYY-MM-DD');
    const day = toDbDate(d);
    const live = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];
    const rows = await this.prisma.reservation.findMany({
      where: { propertyId, status: { in: [...live, ReservationStatus.NO_SHOW] }, OR: [{ checkIn: day }, { checkOut: day }, { checkIn: { lt: day }, checkOut: { gt: day } }] },
      select: {
        id: true, code: true, status: true, channel: true, checkIn: true, checkOut: true, adults: true, children: true, note: true, agentRef: true,
        eta: true, etd: true, arrivalFlight: true, departureFlight: true, pickup: true, dropoff: true, mealPlan: true, overbooked: true,
        guest: { select: { fullName: true, nationality: true } },
        agent: { select: { code: true, name: true } },
        event: { select: { code: true, name: true } },
        rooms: { select: { departureCheckedAt: true, departureCheckedBy: true, departureNote: true, departureResult: true, departurePhotoId: true, inspectionRequestedAt: true, rushRequestedAt: true, room: { select: { number: true, hkStatus: true } } } },
        folios: { select: { id: true } },
      },
      orderBy: { code: 'asc' },
    });
    // Số dư folio của khách đi đang ở: lễ tân thấy còn nợ trước khi bấm Trả phòng. Chỉ vai trò có việc thu tiền (buồng phòng, tài khoản chỉ xem không thấy).
    const due = user && can(user, [Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT], propertyId) ? rows.filter((r) => fromDbDate(r.checkOut) === d && r.status === ReservationStatus.CHECKED_IN) : [];
    const balances = await this.folioBalances(due.flatMap((r) => r.folios.map((f) => f.id)));
    const balanceOf = new Map(due.map((r) => [r.id, r.folios.reduce((a, f) => a + (balances.get(f.id) ?? 0n), 0n).toString()]));
    const view = (r: (typeof rows)[number]) => ({
      id: r.id, code: r.code, status: r.status, channel: r.channel, guest: r.guest.fullName, nationality: r.guest.nationality,
      checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), nights: nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).length,
      adults: r.adults, children: r.children, rooms: r.rooms.map((x) => x.room.number), agent: r.agent?.name ?? null, agentRef: r.agentRef, event: r.event?.name ?? null, note: r.note,
      eta: r.eta, etd: r.etd, arrivalFlight: r.arrivalFlight, departureFlight: r.departureFlight, pickup: r.pickup, dropoff: r.dropoff,
      mealPlan: r.mealPlan,
      // bán vượt chưa xếp phòng: lễ tân phải xếp phòng hoặc chuyển khách
      overbooked: r.overbooked && r.status === ReservationStatus.CONFIRMED,
      // phòng nào chưa sẵn sàng đón khách (chưa sạch / hỏng): lễ tân thấy trước khi bấm nhận phòng
      roomStatus: r.rooms.map((x) => ({ number: x.room.number, hkStatus: x.room.hkStatus, ready: READY_FOR_ARRIVAL.includes(x.room.hkStatus), rushRequestedAt: x.rushRequestedAt })),
      ...(balanceOf.has(r.id) ? { balance: balanceOf.get(r.id) } : {}),
      // buồng phòng đã kiểm phòng / minibar chưa: lễ tân xem trước khi trả phòng, hoàn cọc
      departureCheck: r.rooms.map((x) => ({ number: x.room.number, checkedAt: x.departureCheckedAt, by: x.departureCheckedBy, note: x.departureNote, result: x.departureResult, photoId: x.departurePhotoId, requestedAt: x.inspectionRequestedAt })),
    });
    const isDay = (x: Date) => fromDbDate(x) === d;
    // Việc còn phải làm lên trước, theo giờ khách báo (chưa báo giờ xếp sau), rồi số phòng
    type V = ReturnType<typeof view>;
    const byTime = (todo: ReservationStatus, time: (x: V) => string | null) => (a: V, b: V) =>
      Number(a.status !== todo) - Number(b.status !== todo)
      || (time(a) ?? '99').localeCompare(time(b) ?? '99')
      || (a.rooms[0] ?? '').localeCompare(b.rooms[0] ?? '', 'vi', { numeric: true });
    const arrivals = rows.filter((r) => isDay(r.checkIn)).map(view).sort(byTime(ReservationStatus.CONFIRMED, (x) => x.eta));
    const departures = rows.filter((r) => isDay(r.checkOut) && r.status !== ReservationStatus.NO_SHOW).map(view).sort(byTime(ReservationStatus.CHECKED_IN, (x) => x.etd));
    const stayover = rows.filter((r) => !isDay(r.checkIn) && !isDay(r.checkOut) && r.status !== ReservationStatus.NO_SHOW).map(view).sort(byTime(ReservationStatus.CHECKED_IN, () => null));
    const count = (xs: ReturnType<typeof view>[], st?: string) => (st ? xs.filter((x) => x.status === st).length : xs.length);
    return {
      propertyId, date: d, businessDate: fromDbDate(prop.businessDate),
      summary: {
        arrivals: count(arrivals), arrivalsCheckedIn: count(arrivals, 'CHECKED_IN') + count(arrivals, 'CHECKED_OUT'), noShows: count(arrivals, 'NO_SHOW'),
        departures: count(departures), departuresCheckedOut: count(departures, 'CHECKED_OUT'),
        stayovers: stayover.length, guestsTonight: [...arrivals.filter((a) => a.status !== 'NO_SHOW' && a.checkOut > d), ...stayover].reduce((a, r) => a + r.adults + r.children, 0),
      },
      arrivals, departures, stayovers: stayover,
    };
  }

  /** Số dư từng folio (dương = khách còn nợ, âm = khách dư) */
  private async folioBalances(folioIds: string[]) {
    const m = new Map<string, bigint>();
    if (!folioIds.length) return m;
    const [lines, pays] = await Promise.all([
      this.prisma.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { gross: true } }),
      this.prisma.payment.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { amount: true } }),
    ]);
    for (const l of lines) m.set(l.folioId, (m.get(l.folioId) ?? 0n) + (l._sum.gross ?? 0n));
    for (const p of pays) m.set(p.folioId, (m.get(p.folioId) ?? 0n) - (p._sum.amount ?? 0n));
    return m;
  }
}

/** Thông tin giấy tờ trong ô khách của đặt phòng (từ quét CCCD / hộ chiếu) */
function guestDoc(g: { idType?: 'CCCD' | 'PASSPORT' | 'OTHER'; idNumber?: string; dateOfBirth?: string; gender?: 'MALE' | 'FEMALE' | 'OTHER' }) {
  const idNumber = g.idNumber?.replace(/\s+/g, '').toUpperCase() || undefined;
  return {
    ...(idNumber ? { idNumber, idType: (g.idType ?? 'OTHER') as IdDocType } : {}),
    ...(g.dateOfBirth ? { dateOfBirth: toDbDate(g.dateOfBirth) } : {}),
    ...(g.gender ? { gender: g.gender as Gender } : {}),
  };
}

/** Chỉ lấy các trường hồ sơ đang trống */
function fillEmpty<T extends Record<string, unknown>>(cur: Record<string, unknown>, next: T): Partial<T> {
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && v !== '' && (cur[k] === null || cur[k] === undefined || cur[k] === ''))) as Partial<T>;
}

/** Kiểm tra và tính hạn giữ chỗ cho đặt phòng chờ xác nhận do nhân viên tạo */
function tentativeFields(dto: CreateReservationDto, now = new Date()) {
  if (dto.walkIn) throw new BadRequestException('Khách vãng lai nhận phòng ngay, không đặt dạng chờ xác nhận');
  const latest = latestOption(dto.checkIn);
  const optionUntil = dto.optionUntil ? new Date(dto.optionUntil) : defaultOptionUntil(dto.checkIn, now);
  if (Number.isNaN(optionUntil.getTime())) throw new BadRequestException('Hạn giữ chỗ không hợp lệ');
  if (optionUntil.getTime() <= now.getTime() + 60_000) throw new BadRequestException('Hạn giữ chỗ phải sau thời điểm hiện tại');
  if (optionUntil > latest) throw new BadRequestException('Hạn giữ chỗ không được muộn hơn 23:59 ngày đến');
  return { optionUntil, tentativeReason: (dto.tentativeReason ?? '').trim() || DEFAULT_TENTATIVE_REASON };
}
