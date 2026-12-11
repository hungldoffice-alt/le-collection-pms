import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { routeFolioTx } from '../folio/routing';
import { HousekeepingStatus, NightAuditStatus, Prisma, ReservationStatus, RoomKind } from '@lc/db';
import { addDays, buildJournal, fromDbDate, journalToMisaCsv, toDbDate } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { lockPropertyExclusive } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService, Tx, isUniqueViolation } from '../prisma/prisma.service';
import { InventoryService } from '../reservations/inventory.service';
import { postNightAuditTx } from '../accounting/accounting.service';
import { LedgerService } from '../accounting/ledger.service';
import { postEventChargesTx } from '../mice/posting';

const SHORT: Record<string, string> = { LE_BOUTIQUE: 'BTQ', LE_GARDEN: 'GDN', LE_LODGE: 'LDG', LE_JARDIN: 'JRD', LE_HARMONY: 'HMN' };
const pct = (num: bigint, den: bigint) => (den === 0n ? 0 : Number((num * 10000n) / den) / 100);
const div = (num: bigint, den: bigint) => (den === 0n ? 0n : num / den);

export interface AuditIssues {
  businessDate: string;
  pendingArrivals: { id: string; code: string; guest: string }[];
  pendingDepartures: { id: string; code: string; guest: string; checkOut: string }[];
}

/**
 * Night Audit 5 bước, chạy trong MỘT transaction với khoá độc quyền trên dòng cơ sở:
 *  1. Kiểm tra: khách đến chưa nhận phòng (đánh NO_SHOW nếu được phép), khách đi chưa trả phòng (chặn).
 *  2. Ghi tiền phòng đêm nay cho mọi phòng đang có khách (chống ghi trùng bằng source_key).
 *  3. Chốt sổ: gắn night_audit_id cho mọi dòng folio và thanh toán đến hết ngày; từ đây chỉ điều chỉnh bằng dòng mới.
 *  4. Lập thống kê (công suất, ADR, RevPAR, doanh thu theo USALI) và bút toán tổng hợp TT99 cho MISA.
 *  5. Chuyển ngày kinh doanh sang ngày kế tiếp.
 * Lỗi ở bất kỳ bước nào thì toàn bộ huỷ, ngày kinh doanh giữ nguyên.
 */
@Injectable()
export class NightAuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  private async issues(tx: Tx | PrismaService, propertyId: string, bd: Date): Promise<AuditIssues> {
    const [arr, dep] = await Promise.all([
      tx.reservation.findMany({ where: { propertyId, status: ReservationStatus.CONFIRMED, checkIn: { lte: bd } }, include: { guest: true }, orderBy: { code: 'asc' } }),
      tx.reservation.findMany({ where: { propertyId, status: ReservationStatus.CHECKED_IN, checkOut: { lte: bd } }, include: { guest: true }, orderBy: { code: 'asc' } }),
    ]);
    return {
      businessDate: fromDbDate(bd),
      pendingArrivals: arr.map((r) => ({ id: r.id, code: r.code, guest: r.guest.fullName })),
      pendingDepartures: dep.map((r) => ({ id: r.id, code: r.code, guest: r.guest.fullName, checkOut: fromDbDate(r.checkOut) })),
    };
  }

  async preview(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!p) throw new NotFoundException('Không có cơ sở ' + propertyId);
    const i = await this.issues(this.prisma, propertyId, p.businessDate);
    return { ...i, ready: i.pendingArrivals.length === 0 && i.pendingDepartures.length === 0 };
  }

  async run(propertyId: string, opts: { markNoShows?: boolean }, actor?: string) {
    try {
      return await this.prisma.$transaction((tx) => this.runTx(tx, propertyId, opts, actor), { maxWait: 20_000, timeout: 120_000 });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Ngày kinh doanh này đã được Night Audit');
      throw e;
    }
  }

  private async runTx(tx: Tx, propertyId: string, opts: { markNoShows?: boolean }, actor?: string) {
    const prop = await lockPropertyExclusive(tx, propertyId);
    const bd = prop.businessDate;
    const bdIso = fromDbDate(bd);
    const na = await tx.nightAudit.create({ data: { propertyId, businessDate: bd, status: NightAuditStatus.RUNNING, step: 0, startedBy: actor } });

    // ---- Bước 1: kiểm tra trước khi chốt
    const iss = await this.issues(tx, propertyId, bd);
    if (iss.pendingDepartures.length) throw new ConflictException({ message: 'Còn khách đến hạn trả phòng chưa làm thủ tục', ...iss });
    if (iss.pendingArrivals.length && !opts.markNoShows) throw new ConflictException({ message: 'Còn khách đến chưa nhận phòng. Nhận phòng hoặc chạy lại với markNoShows=true', ...iss });
    const noShows: string[] = [];
    for (const a of iss.pendingArrivals) {
      const res = await tx.reservation.findUniqueOrThrow({ where: { id: a.id }, include: { rooms: true } });
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      await this.inventory.release(tx, res.rooms.map((r) => r.id));
      await tx.reservation.update({ where: { id: a.id }, data: { status: ReservationStatus.NO_SHOW } });
      await this.audit.log(tx, { actor, propertyId, action: 'reservation.no_show', entity: 'reservation', entityId: a.id, before: { status: 'CONFIRMED' }, after: { status: 'NO_SHOW', nightAuditId: na.id } });
      noShows.push(a.code);
    }

    // ---- Bước 2: ghi tiền phòng đêm nay
    const inHouse = await tx.reservation.findMany({
      where: { propertyId, status: ReservationStatus.CHECKED_IN, checkIn: { lte: bd }, checkOut: { gt: bd } },
      include: { rooms: { include: { room: true } }, folios: { orderBy: { createdAt: 'asc' }, take: 1 }, guest: { select: { fullName: true } } },
      orderBy: { code: 'asc' },
    });
    let roomChargesPosted = 0;
    for (const r of inHouse) {
      const folio = r.folios[0] ?? (await tx.folio.create({ data: { propertyId, reservationId: r.id, label: 'Khách' } }));
      for (const rr of r.rooms) {
        const sourceKey = `ROOM:${rr.id}:${bdIso}`;
        if (await tx.folioLine.findUnique({ where: { sourceKey } })) continue;
        if (rr.ratePerNight <= 0n) continue; // phòng miễn phí (complimentary)
        // Phòng đoàn chọn chuyển tiền phòng: ghi vào folio tổng của sự kiện
        const to = await routeFolioTx(tx, r.id, 'ROOM', folio.id);
        await this.folio.chargeTx(tx, { folioId: to.folioId, property: prop, department: 'ROOM', gross: rr.ratePerNight, description: `${to.routed ? `${r.guest.fullName}: ` : ''}Tiền phòng ${rr.room.number} đêm ${bdIso.slice(8, 10)}/${bdIso.slice(5, 7)}`, sourceKey, actor: actor ?? 'night-audit' });
        roomChargesPosted++;
      }
      // Phụ thu giường phụ mỗi đêm
      for (const rr of r.rooms) {
        if (rr.extraBeds <= 0 || rr.extraBedRate <= 0n) continue;
        const sourceKey = `XBED:${rr.id}:${bdIso}`;
        if (await tx.folioLine.findUnique({ where: { sourceKey } })) continue;
        const to = await routeFolioTx(tx, r.id, 'EXTRA_BED', folio.id);
        await this.folio.chargeTx(tx, { folioId: to.folioId, property: prop, department: 'EXTRA_BED', gross: rr.extraBedRate * BigInt(rr.extraBeds), description: `${to.routed ? `${r.guest.fullName}: ` : ''}Giường phụ x${rr.extraBeds} phòng ${rr.room.number} đêm ${bdIso.slice(8, 10)}/${bdIso.slice(5, 7)}`, sourceKey, actor: actor ?? 'night-audit' });
      }
    }

    // Doanh thu tiệc, sự kiện (BEO) của các buổi hôm nay chưa ghi: vào folio tổng của sự kiện đã chốt
    const events = await postEventChargesTx(tx, this.folio, prop, actor ?? 'night-audit');

    // Phòng có khách qua đêm nay cần dọn vào sáng mai (kể cả phòng con của villa nguyên căn).
    const stayRooms = await tx.roomNight.findMany({ where: { propertyId, night: bd, reservationRoom: { reservation: { status: ReservationStatus.CHECKED_IN } } }, select: { roomId: true } });
    const markedDirty = (await tx.room.updateMany({ where: { id: { in: stayRooms.map((r) => r.roomId) }, hkStatus: { in: [HousekeepingStatus.CLEAN, HousekeepingStatus.INSPECTED] } }, data: { hkStatus: HousekeepingStatus.DIRTY } })).count;

    // ---- Bước 3: chốt sổ mọi phát sinh đến hết ngày
    const lockedLines = await tx.folioLine.updateMany({ where: { propertyId, businessDate: { lte: bd }, nightAuditId: null }, data: { nightAuditId: na.id } });
    const lockedPayments = await tx.payment.updateMany({ where: { propertyId, businessDate: { lte: bd }, nightAuditId: null }, data: { nightAuditId: na.id } });

    // ---- Bước 4: thống kê và bút toán tổng hợp
    const lines = await tx.folioLine.findMany({ where: { nightAuditId: na.id }, select: { usaliDept: true, revenueAccount: true, net: true, serviceCharge: true, vat: true, gross: true, sourceKey: true } });
    const payments = await tx.payment.findMany({ where: { nightAuditId: na.id }, select: { method: true, amount: true, agentId: true } });

    const roomsAvailable = BigInt(await tx.room.count({ where: { propertyId, isActive: true, kind: { not: RoomKind.WHOLE_VILLA } } }));
    // Phòng có khách đêm nay: đêm OCCUPIED/VIRTUAL_BLOCK của đặt phòng đang ở, không đếm phòng cha nguyên căn (đã đếm qua phòng con).
    const roomsOccupied = BigInt(
      await tx.roomNight.count({ where: { propertyId, night: bd, room: { kind: { not: RoomKind.WHOLE_VILLA } }, reservationRoom: { reservation: { status: ReservationStatus.CHECKED_IN } } } }),
    );
    const byDept: Record<string, { net: bigint; serviceCharge: bigint; vat: bigint; gross: bigint }> = {};
    for (const l of lines) {
      const d = (byDept[l.usaliDept] ??= { net: 0n, serviceCharge: 0n, vat: 0n, gross: 0n });
      d.net += l.net; d.serviceCharge += l.serviceCharge; d.vat += l.vat; d.gross += l.gross;
    }
    const byMethod: Record<string, bigint> = {};
    for (const p of payments) byMethod[p.method] = (byMethod[p.method] ?? 0n) + p.amount;
    // ADR/RevPAR chỉ tính tiền phòng đêm nay do Night Audit ghi, không lẫn phụ thu hay điều chỉnh ngày cũ.
    const roomRevenue = lines.filter((l) => l.sourceKey?.startsWith('ROOM:')).reduce((a, l) => a + l.net, 0n);
    const summary = {
      businessDate: bdIso,
      noShows,
      roomChargesPosted,
      eventChargesPosted: events.lines,
      eventRevenue: events.gross,
      roomsMarkedDirty: markedDirty,
      lockedLines: lockedLines.count,
      lockedPayments: lockedPayments.count,
      roomsAvailable,
      roomsOccupied,
      occupancyPct: pct(roomsOccupied, roomsAvailable),
      roomRevenueTonight: roomRevenue,
      adr: div(roomRevenue, roomsOccupied),
      revpar: div(roomRevenue, roomsAvailable),
      revenueByUsali: byDept,
      paymentsByMethod: byMethod,
      totals: {
        net: lines.reduce((a, l) => a + l.net, 0n),
        serviceCharge: lines.reduce((a, l) => a + l.serviceCharge, 0n),
        vat: lines.reduce((a, l) => a + l.vat, 0n),
        gross: lines.reduce((a, l) => a + l.gross, 0n),
        paid: payments.reduce((a, p) => a + p.amount, 0n),
      },
    };
    const voucherNo = `NA-${SHORT[propertyId] ?? propertyId}-${bdIso.replace(/-/g, '')}`;
    const journal = buildJournal(lines, payments);
    if (journal.length) {
      await tx.journalLine.createMany({
        data: journal.map((j, i) => ({ nightAuditId: na.id, propertyId, businessDate: bd, voucherNo, lineNo: i + 1, description: j.description, debitAccount: j.debitAccount, creditAccount: j.creditAccount, amount: j.amount, usaliDept: j.usaliDept })),
      });
    }
    // Ghi sổ cái pháp lý (TT99) trong cùng transaction: kỳ đã khoá thì Night Audit không chạy được
    await postNightAuditTx(this.ledger, tx, { id: na.id, propertyId, businessDate: bdIso, actor }, journal, payments);

    // ---- Bước 5: chuyển ngày kinh doanh
    const next = addDays(bdIso, 1);
    await tx.property.update({ where: { id: propertyId }, data: { businessDate: toDbDate(next) } });
    const json = JSON.parse(JSON.stringify(summary)) as Prisma.InputJsonValue; // BigInt → chuỗi
    const done = await tx.nightAudit.update({ where: { id: na.id }, data: { status: NightAuditStatus.COMPLETED, step: 5, completedAt: new Date(), summary: json } });
    await this.audit.log(tx, { actor, propertyId, action: 'night_audit.complete', entity: 'night_audit', entityId: na.id, before: { businessDate: bdIso }, after: { businessDate: next, voucherNo, journalLines: journal.length } });
    return { ...done, voucherNo, nextBusinessDate: next, journal };
  }

  async get(id: string) {
    const na = await this.prisma.nightAudit.findUnique({ where: { id }, include: { journal: { orderBy: { lineNo: 'asc' } } } });
    if (!na) throw new NotFoundException('Không có Night Audit');
    return na;
  }

  list(propertyId: string) {
    return this.prisma.nightAudit.findMany({ where: { propertyId }, orderBy: { businessDate: 'desc' }, take: 60 });
  }

  async misaCsv(id: string) {
    const na = await this.get(id);
    return {
      filename: `MISA_${na.propertyId}_${fromDbDate(na.businessDate)}.csv`,
      body: journalToMisaCsv(na.journal.map((j) => ({ ...j, businessDate: fromDbDate(j.businessDate) }))),
    };
  }
}
