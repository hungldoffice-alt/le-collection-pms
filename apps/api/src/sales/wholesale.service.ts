import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ReservationStatus } from '@lc/db';
import { focWithinLimit, fromDbDate, rebateAmount, rebateTier, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { LedgerService } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { groupFocStatusTx } from '../common/group-foc';
import { PrismaService } from '../prisma/prisma.service';
import type { FocGrantDto, WholesaleTermsDto } from './wholesale.dto';

const todayVN = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10) as IsoDate;
const lastDay = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) as IsoDate;
};

/**
 * Phase 106: hợp đồng đại lý / hãng lữ hành (wholesaler, tour operator).
 * - Phòng miễn phí cho đoàn (FOC): 1 phòng-đêm cho mỗi N phòng-đêm trả tiền, tối đa M mỗi đoàn. Kinh doanh chọn đêm cụ thể;
 *   giá đêm đó về 0 (Night Audit không ghi tiền phòng), giá gốc được giữ để thu hồi. Đoàn giảm phòng làm vượt hạn mức
 *   thì trả phòng bị chặn (FOC_OVER_LIMIT) cho tới khi thu hồi bớt.
 * - Thưởng sản lượng năm: bậc theo số phòng-đêm đã ở thực tế (đêm đã ghi tiền phòng qua Night Audit, không tính đêm miễn phí),
 *   tỷ lệ bậc áp trên toàn bộ doanh thu phòng thuần của năm; trích trước theo tháng (luỹ kế) Nợ 521 / Có 3388 (đối tác đại lý).
 */
@Injectable()
export class WholesaleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  private async contract(id: string) {
    const c = await this.prisma.salesContract.findUnique({ where: { id }, include: { agent: { select: { id: true, code: true, name: true } }, rebateTiers: { orderBy: { minRoomNights: 'asc' } } } });
    if (!c) throw new NotFoundException('Không có hợp đồng');
    return c;
  }

  async setTerms(contractId: string, dto: WholesaleTermsDto, u: AuthUser) {
    const c = await this.contract(contractId);
    const mins = dto.tiers.map((t) => t.minRoomNights);
    if (new Set(mins).size !== mins.length) throw new BadRequestException('Hai bậc thưởng trùng số phòng-đêm');
    const sorted = [...dto.tiers].sort((a, b) => a.minRoomNights - b.minRoomNights);
    for (let i = 1; i < sorted.length; i++) if (sorted[i].rebateBp < sorted[i - 1].rebateBp) throw new BadRequestException('Bậc cao hơn phải có tỷ lệ thưởng không thấp hơn bậc dưới');
    return this.prisma.$transaction(async (tx) => {
      await tx.salesContract.update({ where: { id: contractId }, data: { focPerPaid: dto.focPerPaid ?? null, focMaxPerGroup: dto.focMaxPerGroup ?? null } });
      await tx.contractRebateTier.deleteMany({ where: { contractId } });
      if (sorted.length) await tx.contractRebateTier.createMany({ data: sorted.map((t) => ({ contractId, minRoomNights: t.minRoomNights, rebateBp: t.rebateBp })) });
      await this.audit.log(tx, {
        actor: u.username,
        propertyId: c.propertyId,
        action: 'sales.wholesale_terms',
        entity: 'sales_contract',
        entityId: contractId,
        before: { focPerPaid: c.focPerPaid, focMaxPerGroup: c.focMaxPerGroup, tiers: c.rebateTiers.map((t) => [t.minRoomNights, t.rebateBp]) },
        after: { focPerPaid: dto.focPerPaid ?? null, focMaxPerGroup: dto.focMaxPerGroup ?? null, tiers: sorted.map((t) => [t.minRoomNights, t.rebateBp]) },
      });
      return tx.salesContract.findUnique({ where: { id: contractId }, include: { rebateTiers: { orderBy: { minRoomNights: 'asc' } } } });
    });
  }

  // ------------------------------------------------------------ FOC của đoàn

  async focStatus(eventId: string) {
    const ev = await this.prisma.event.findUnique({ where: { id: eventId }, select: { id: true, code: true, name: true, propertyId: true } });
    if (!ev) throw new NotFoundException('Không có đoàn / sự kiện');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: ev.propertyId }, select: { businessDate: true } });
    const status = await groupFocStatusTx(this.prisma, eventId);
    const grants = await this.prisma.groupFocGrant.findMany({ where: { eventId }, include: { reservationRoom: { select: { room: { select: { number: true } }, reservation: { select: { code: true, status: true } } } } }, orderBy: [{ night: 'asc' }] });
    // Các phòng có thể chọn: đặt phòng chưa trả, đêm từ ngày kinh doanh trở đi
    const rooms = await this.prisma.reservationRoom.findMany({
      where: { reservation: { eventId, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN] }, houseUse: false } },
      select: { id: true, ratePerNight: true, room: { select: { number: true } }, reservation: { select: { code: true, checkIn: true, checkOut: true } } },
      orderBy: { reservation: { code: 'asc' } },
    });
    return {
      event: ev,
      businessDate: fromDbDate(prop.businessDate),
      ...status,
      grants: grants.map((g) => ({ id: g.id, night: fromDbDate(g.night), room: g.reservationRoom.room.number, reservation: g.reservationRoom.reservation.code, status: g.reservationRoom.reservation.status, originalRate: g.originalRate.toString(), reason: g.reason, grantedBy: g.grantedBy, grantedAt: g.grantedAt })),
      rooms: rooms.map((r) => ({ id: r.id, room: r.room.number, reservation: r.reservation.code, checkIn: fromDbDate(r.reservation.checkIn), checkOut: fromDbDate(r.reservation.checkOut), rate: r.ratePerNight.toString() })),
    };
  }

  async grantFoc(eventId: string, dto: FocGrantDto, u: AuthUser) {
    const nights = [...new Set(dto.nights)].sort();
    return this.prisma.serializable(async (tx) => {
      const [ev] = await tx.$queryRaw<{ id: string; property_id: string }[]>`SELECT id, property_id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
      if (!ev) throw new NotFoundException('Không có đoàn / sự kiện');
      const rr = await tx.reservationRoom.findUnique({ where: { id: dto.reservationRoomId }, include: { reservation: true, nightRates: true, room: { select: { number: true } } } });
      if (!rr || rr.reservation.eventId !== eventId) throw new BadRequestException('Phòng không thuộc đoàn này');
      const r = rr.reservation;
      if (r.status !== ReservationStatus.CONFIRMED && r.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Chỉ cho miễn phí phòng của đặt phòng chưa trả');
      if (r.houseUse) throw new ConflictException('Đặt phòng nội bộ đã miễn phí');
      const prop = await tx.property.findUniqueOrThrow({ where: { id: r.propertyId }, select: { businessDate: true } });
      const bd = fromDbDate(prop.businessDate);
      const ci = fromDbDate(r.checkIn);
      const co = fromDbDate(r.checkOut);
      const plan: { night: string; rate: bigint }[] = [];
      for (const n of nights) {
        if (n < ci || n >= co) throw new BadRequestException(`Đêm ${n.split('-').reverse().join('/')} không nằm trong kỳ ở của ${r.code}`);
        if (n < bd) throw new ConflictException(`Đêm ${n.split('-').reverse().join('/')} đã qua Night Audit`);
        if (await tx.folioLine.findUnique({ where: { sourceKey: `ROOM:${rr.id}:${n}` }, select: { id: true } })) throw new ConflictException(`Đêm ${n.split('-').reverse().join('/')} đã ghi tiền phòng`);
        if (await tx.groupFocGrant.findUnique({ where: { reservationRoomId_night: { reservationRoomId: rr.id, night: toDbDate(n) } }, select: { id: true } })) throw new ConflictException(`Đêm ${n.split('-').reverse().join('/')} của phòng ${rr.room.number} đã miễn phí`);
        const rate = rr.nightRates.find((x) => fromDbDate(x.night) === n)?.rate ?? rr.ratePerNight;
        if (rate <= 0n) throw new ConflictException(`Đêm ${n.split('-').reverse().join('/')} đang có giá 0`);
        plan.push({ night: n, rate });
      }
      const s = await groupFocStatusTx(tx, eventId);
      if (!s.contract?.focPerPaid) throw new ConflictException('Hợp đồng của đoàn không có điều khoản phòng miễn phí (FOC)');
      if (!focWithinLimit(s.total, s.granted, plan.length, s.contract.focPerPaid, s.contract.focMaxPerGroup))
        throw new ConflictException({
          statusCode: 409,
          code: 'FOC_NOT_ELIGIBLE',
          message: `Đoàn có ${s.total} phòng-đêm, đã miễn phí ${s.granted}; thêm ${plan.length} thì vượt điều kiện 1/${s.contract.focPerPaid}${s.contract.focMaxPerGroup !== null ? `, tối đa ${s.contract.focMaxPerGroup}` : ''}.`,
        });
      for (const p of plan) {
        const night = toDbDate(p.night);
        await tx.groupFocGrant.create({ data: { eventId, reservationRoomId: rr.id, night, originalRate: p.rate, reason: dto.reason.trim(), grantedBy: u.username } });
        await tx.reservationNightRate.upsert({ where: { reservationRoomId_night: { reservationRoomId: rr.id, night } }, update: { rate: 0n }, create: { reservationRoomId: rr.id, night, rate: 0n } });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'sales.foc_grant', entity: 'event', entityId: eventId, after: { reservation: r.code, room: rr.room.number, nights: plan.map((p) => p.night), value: plan.reduce((a, p) => a + p.rate, 0n).toString(), reason: dto.reason } });
      return groupFocStatusTx(tx, eventId);
    });
  }

  async revokeFoc(eventId: string, grantId: string, reason: string, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
      const g = await tx.groupFocGrant.findUnique({ where: { id: grantId }, include: { reservationRoom: { include: { reservation: true, room: { select: { number: true } } } } } });
      if (!g || g.eventId !== eventId) throw new NotFoundException('Không có đêm miễn phí này');
      const r = g.reservationRoom.reservation;
      const prop = await tx.property.findUniqueOrThrow({ where: { id: r.propertyId }, select: { businessDate: true } });
      const n = fromDbDate(g.night);
      const live = r.status === ReservationStatus.CONFIRMED || r.status === ReservationStatus.CHECKED_IN;
      // Đêm đã qua Night Audit thì không ghi lại tiền phòng được: chỉ thu hồi khi đặt phòng đã huỷ (để giải phóng hạn mức)
      if (live && n < fromDbDate(prop.businessDate)) throw new ConflictException('Đêm này đã qua Night Audit, không thu hồi được; ghi phụ thu nếu cần');
      if (live) await tx.reservationNightRate.upsert({ where: { reservationRoomId_night: { reservationRoomId: g.reservationRoomId, night: g.night } }, update: { rate: g.originalRate }, create: { reservationRoomId: g.reservationRoomId, night: g.night, rate: g.originalRate } });
      await tx.groupFocGrant.delete({ where: { id: grantId } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'sales.foc_revoke', entity: 'event', entityId: eventId, before: { reservation: r.code, room: g.reservationRoom.room.number, night: n, originalRate: g.originalRate.toString() }, after: { reason, rateRestored: live } });
      return groupFocStatusTx(tx, eventId);
    });
  }

  // ------------------------------------------------------------ thưởng sản lượng

  /** Sản lượng thực tế theo tháng của năm: phòng-đêm đã ghi tiền phòng và doanh thu phòng thuần (không gồm phần gói, phí phục vụ, VAT) */
  private async monthly(contractId: string, year: number, to?: IsoDate) {
    const from = toDbDate(`${year}-01-01`);
    const until = toDbDate(to ?? `${year}-12-31`);
    return this.prisma.$queryRaw<{ month: string; room_nights: bigint; net: bigint }[]>`
      select to_char(fl.business_date, 'YYYY-MM') as month, count(*)::bigint as room_nights, coalesce(sum(fl.net), 0)::bigint as net
      from folio_lines fl
      join reservation_rooms rr on fl.source_key like 'ROOM:%' and rr.id::text = split_part(fl.source_key, ':', 2)
      join reservations r on r.id = rr.reservation_id
      where r.contract_id = ${contractId}::uuid and fl.business_date between ${from} and ${until} and fl.gross > 0
      group by 1 order by 1`;
  }

  async production(contractId: string, year = Number(todayVN().slice(0, 4))) {
    const c = await this.contract(contractId);
    const rows = await this.monthly(contractId, year);
    const roomNights = rows.reduce((a, r) => a + Number(r.room_nights), 0);
    const base = rows.reduce((a, r) => a + r.net, 0n);
    const t = rebateTier(c.rebateTiers, roomNights);
    const accruals = await this.prisma.contractRebateAccrual.findMany({ where: { contractId, period: { startsWith: `${year}-` } }, orderBy: { period: 'asc' } });
    return {
      contract: { id: c.id, code: c.code, propertyId: c.propertyId, agent: c.agent, focPerPaid: c.focPerPaid, focMaxPerGroup: c.focMaxPerGroup, tiers: c.rebateTiers.map((x) => ({ minRoomNights: x.minRoomNights, rebateBp: x.rebateBp })) },
      year,
      months: rows.map((r) => ({ month: r.month, roomNights: Number(r.room_nights), net: r.net.toString() })),
      roomNights,
      base: base.toString(),
      tier: t.current,
      next: t.next,
      toNext: t.toNext,
      rebate: rebateAmount(base, t.bp).toString(),
      accrued: accruals.reduce((a, x) => a + x.delta, 0n).toString(),
      accruals: accruals.map((a) => ({ period: a.period, roomNights: a.roomNights, base: a.base.toString(), rebateBp: a.rebateBp, cumulative: a.cumulative.toString(), delta: a.delta.toString(), entryId: a.entryId, createdBy: a.createdBy, createdAt: a.createdAt })),
    };
  }

  /** Trích trước thưởng luỹ kế đến hết tháng; phần chênh so với đã trích ghi sổ (Nợ 521 / Có 3388, âm thì ngược lại) */
  async accrue(contractId: string, period: string, u: AuthUser) {
    const c = await this.contract(contractId);
    if (!c.rebateTiers.length) throw new ConflictException('Hợp đồng chưa có bậc thưởng sản lượng');
    const today = todayVN();
    if (period > today.slice(0, 7)) throw new BadRequestException('Chưa tới kỳ này');
    const year = Number(period.slice(0, 4));
    const end = lastDay(period);
    const rows = await this.monthly(contractId, year, end < today ? end : today);
    const roomNights = rows.reduce((a, r) => a + Number(r.room_nights), 0);
    const base = rows.reduce((a, r) => a + r.net, 0n);
    const bp = rebateTier(c.rebateTiers, roomNights).bp;
    const cumulative = rebateAmount(base, bp);
    const postingDate = end < today ? end : today;
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_contracts WHERE id = ${contractId}::uuid FOR UPDATE`;
      const prev = await tx.contractRebateAccrual.findMany({ where: { contractId, period: { startsWith: `${year}-` } } });
      if (prev.some((p) => p.period === period)) throw new ConflictException(`Kỳ ${period.slice(5)}/${period.slice(0, 4)} đã trích`);
      if (prev.some((p) => p.period > period)) throw new ConflictException('Đã trích kỳ sau, không trích lùi được');
      const delta = cumulative - prev.reduce((a, p) => a + p.delta, 0n);
      let entryId: string | null = null;
      if (delta !== 0n) {
        const amt = delta > 0n ? delta : -delta;
        const partner = { partnerType: 'AGENT', partnerId: c.agentId };
        const e = await this.ledger.postTx(tx, {
          voucherType: 'TH',
          postingDate,
          propertyId: c.propertyId,
          description: `${delta > 0n ? 'Trích trước' : 'Ghi giảm'} thưởng sản lượng ${c.agent.name} (HĐ ${c.code}) đến ${period.slice(5)}/${period.slice(0, 4)}: ${roomNights} phòng-đêm`,
          counterparty: c.agent.name,
          source: 'REBATE',
          sourceRef: `REBATE:${contractId}:${period}`,
          actor: u.username,
          lines:
            delta > 0n
              ? [{ account: '521', debit: amt, usaliDept: 'ROOM' }, { account: '3388', credit: amt, ...partner }]
              : [{ account: '3388', debit: amt, ...partner }, { account: '521', credit: amt, usaliDept: 'ROOM' }],
        });
        entryId = e.id;
      }
      const row = await tx.contractRebateAccrual.create({ data: { contractId, period, roomNights, base, rebateBp: bp, cumulative, delta, entryId, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'sales.rebate_accrue', entity: 'sales_contract', entityId: contractId, after: { period, roomNights, base: base.toString(), bp, cumulative: cumulative.toString(), delta: delta.toString(), entryId } });
      return { ...row, base: row.base.toString(), cumulative: row.cumulative.toString(), delta: row.delta.toString() };
    });
  }
}

