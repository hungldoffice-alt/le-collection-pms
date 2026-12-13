import { BadRequestException, Controller, Get, Injectable, Param, Query } from '@nestjs/common';
import { ReservationStatus, Role } from '@lc/db';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { Allow } from '../auth/decorators';
import type { LedgerService } from './ledger.service';

/**
 * Sổ tiền cọc riêng (bản sửa 5 sau đánh giá kiến trúc).
 *
 * Cọc khách trả trước vẫn ghi Nợ 111/112 / Có 131 như mọi khoản thu. Cuối mỗi Kiểm toán đêm, PMS chụp số cọc còn giữ của
 * từng đặt phòng chưa nhận phòng (hoặc đã huỷ, không đến mà chưa hoàn) vào deposit_ledger_snapshots, rồi kết chuyển trong
 * TK 131 sang đối tượng DEPOSIT để số dư đối tượng này luôn bằng tổng sổ cọc:
 *   cọc tăng:  Nợ 131 (khách) / Có 131 (DEPOSIT)      cọc giảm (nhận phòng, hoàn, mất cọc): ngược lại
 * Bảng cân đối tách dư Có của đối tượng DEPOSIT sang chỉ tiêu 312 "Người mua trả tiền trước", không bù trừ với phải thu.
 */
export const DEPOSIT_PARTNER = 'DEPOSIT';
export const DEPOSIT_ACCOUNT = '131';
/** Đặt phòng còn giữ cọc: chưa nhận phòng, hoặc đã huỷ / không đến mà chưa hoàn hết */
const HOLDING: ReservationStatus[] = [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.WAITLIST, ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW];

/** Số cọc còn giữ theo đặt phòng (số dư Có của các folio, chỉ đặt phòng có khoản cọc) */
export async function heldDepositsTx(tx: Tx, propertyId: string): Promise<Map<string, bigint>> {
  const rows = await tx.$queryRaw<{ reservation_id: string; held: bigint }[]>`
    WITH res AS (
      SELECT r.id FROM reservations r
      WHERE r.property_id = ${propertyId} AND r.status::text = ANY(${HOLDING as string[]})
        AND EXISTS (SELECT 1 FROM folios f JOIN payments p ON p.folio_id = f.id WHERE f.reservation_id = r.id AND p.is_deposit)
    )
    SELECT res.id AS reservation_id,
           (COALESCE((SELECT SUM(p.amount) FROM payments p JOIN folios f ON f.id = p.folio_id WHERE f.reservation_id = res.id), 0)
          - COALESCE((SELECT SUM(l.gross) FROM folio_lines l JOIN folios f ON f.id = l.folio_id WHERE f.reservation_id = res.id), 0))::bigint AS held
    FROM res`;
  return new Map(rows.filter((r) => r.held > 0n).map((r) => [r.reservation_id, r.held]));
}

/** Số dư Có của TK 131 đối tượng DEPOSIT của cơ sở đến hết ngày */
export async function depositGlBalanceTx(tx: Tx, propertyId: string, upTo: IsoDate): Promise<bigint> {
  const r = await tx.glLine.aggregate({ where: { accountCode: DEPOSIT_ACCOUNT, partnerType: DEPOSIT_PARTNER, propertyId, postingDate: { lte: toDbDate(upTo) } }, _sum: { credit: true, debit: true } });
  return (r._sum.credit ?? 0n) - (r._sum.debit ?? 0n);
}

/** Bước trong Kiểm toán đêm: chụp sổ cọc và kết chuyển chênh lệch trong TK 131. Chạy lại cùng NA thì trả lần chụp cũ. */
export async function depositLedgerNightTx(ledger: LedgerService, tx: Tx, a: { propertyId: string; businessDate: IsoDate; nightAuditId: string; actor?: string }) {
  const prev = await tx.depositLedgerRun.findUnique({ where: { nightAuditId: a.nightAuditId } });
  if (prev) return { reservations: prev.reservations, held: prev.total.toString(), transferred: prev.transferred.toString(), entryId: prev.glEntryId };
  const held = await heldDepositsTx(tx, a.propertyId);
  const bd = toDbDate(a.businessDate);
  const total = [...held.values()].reduce((s, x) => s + x, 0n);
  const gl = await depositGlBalanceTx(tx, a.propertyId, a.businessDate);
  const diff = total - gl;
  let entryId: string | null = null;
  if (diff !== 0n) {
    const amt = diff > 0n ? diff : -diff;
    const d = diff > 0n ? 'Kết chuyển tiền cọc khách trả trước vào sổ cọc' : 'Kết chuyển tiền cọc ra khỏi sổ cọc (nhận phòng, hoàn, mất cọc)';
    const dep = { account: DEPOSIT_ACCOUNT, description: d, propertyId: a.propertyId, partnerType: DEPOSIT_PARTNER, partnerId: a.propertyId };
    const guest = { account: DEPOSIT_ACCOUNT, description: d, propertyId: a.propertyId };
    const e = await ledger.postTx(tx, {
      voucherType: 'TH', postingDate: a.businessDate, propertyId: a.propertyId, description: `${d} ngày ${a.businessDate.split('-').reverse().join('/')} (${a.propertyId})`,
      source: 'DEPOSIT_LEDGER', sourceRef: `NA-DEP:${a.nightAuditId}`, actor: a.actor ?? 'night-audit',
      lines: diff > 0n ? [{ ...guest, debit: amt }, { ...dep, credit: amt }] : [{ ...dep, debit: amt }, { ...guest, credit: amt }],
    });
    entryId = e.id;
  }
  await tx.depositLedgerRun.create({
    data: {
      propertyId: a.propertyId, businessDate: bd, nightAuditId: a.nightAuditId, total, reservations: held.size, transferred: diff, glEntryId: entryId,
      lines: { create: [...held].map(([reservationId, h]) => ({ propertyId: a.propertyId, businessDate: bd, reservationId, held: h })) },
    },
  });
  return { reservations: held.size, held: total.toString(), transferred: diff.toString(), entryId };
}

type Row = { reservationId: string; code: string; guest: string; status: string; checkIn: string; opening: string; received: string; refunded: string; forfeited: string; applied: string; closing: string };

@Injectable()
export class DepositLedgerService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Sổ cọc theo kỳ: đầu kỳ (sổ chụp ở Kiểm toán đêm gần nhất trước kỳ), nhận cọc, hoàn cọc, phí huỷ / không đến (mất cọc),
   * cấn trừ khi nhận phòng (phần còn lại), cuối kỳ (sổ chụp ở Kiểm toán đêm cuối kỳ); đối chiếu với số dư TK 131 DEPOSIT.
   */
  async report(propertyId: string, from: IsoDate, to: IsoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 366) throw new BadRequestException('Tối đa 366 ngày');
    const db = this.prisma;
    const lastRun = (where: { lt?: Date; lte?: Date }) => db.depositLedgerRun.findFirst({ where: { propertyId, businessDate: where }, orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }], select: { id: true, businessDate: true } });
    const [openRun, closeRun] = await Promise.all([lastRun({ lt: toDbDate(from) }), lastRun({ lte: toDbDate(to) })]);
    const snap = async (run: { id: string } | null) => {
      if (!run) return new Map<string, bigint>();
      const rows = await db.depositLedgerSnapshot.findMany({ where: { runId: run.id }, select: { reservationId: true, held: true } });
      return new Map(rows.map((r) => [r.reservationId, r.held]));
    };
    const openNa = openRun?.businessDate ?? null, closeNa = closeRun?.businessDate ?? null;
    const [opening, closing] = await Promise.all([snap(openRun), snap(closeRun)]);
    // Phát sinh trong kỳ theo ngày kinh doanh, chỉ các ngày đã qua Kiểm toán đêm (để khớp với sổ chụp)
    const periodTo = closeNa ? fromDbDate(closeNa) : null;
    const moveFrom = toDbDate(from);
    const moves = periodTo && periodTo >= from
      ? await db.$queryRaw<{ reservation_id: string; received: bigint; refunded: bigint; forfeited: bigint }[]>`
          SELECT f.reservation_id,
                 COALESCE(SUM(CASE WHEN x.kind = 'P' AND x.is_deposit AND x.amount > 0 THEN x.amount END), 0)::bigint AS received,
                 COALESCE(SUM(CASE WHEN x.kind = 'P' AND x.amount < 0 THEN -x.amount END), 0)::bigint AS refunded,
                 COALESCE(SUM(CASE WHEN x.kind = 'L' AND x.department = 'CANCEL_FEE' THEN x.amount END), 0)::bigint AS forfeited
          FROM (
            SELECT 'P' AS kind, folio_id, amount, is_deposit, NULL::text AS department, business_date FROM payments WHERE property_id = ${propertyId}
            UNION ALL
            SELECT 'L', folio_id, gross, false, department, business_date FROM folio_lines WHERE property_id = ${propertyId}
          ) x JOIN folios f ON f.id = x.folio_id JOIN reservations r ON r.id = f.reservation_id
          WHERE x.business_date BETWEEN ${moveFrom} AND ${toDbDate(periodTo)}
            -- khách đã nhận phòng: chỉ tính phát sinh trước ngày đến (phát sinh khi ở thuộc folio lưu trú, không thuộc sổ cọc)
            AND (r.status::text = ANY(${HOLDING as string[]}) OR x.business_date < r.check_in)
            AND (f.reservation_id = ANY(${[...new Set([...opening.keys(), ...closing.keys()])]}::uuid[])
                 OR EXISTS (SELECT 1 FROM payments p2 WHERE p2.folio_id = f.id AND p2.is_deposit AND p2.business_date BETWEEN ${moveFrom} AND ${toDbDate(periodTo)}))
          GROUP BY f.reservation_id`
      : [];
    const mv = new Map(moves.map((m) => [m.reservation_id, m]));
    const ids = [...new Set([...opening.keys(), ...closing.keys(), ...mv.keys()])];
    const res = ids.length ? await db.reservation.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, status: true, checkIn: true, guest: { select: { fullName: true } } } }) : [];
    const info = new Map(res.map((r) => [r.id, r]));
    const tot = { opening: 0n, received: 0n, refunded: 0n, forfeited: 0n, applied: 0n, closing: 0n };
    const rows: Row[] = ids.map((id) => {
      const o = opening.get(id) ?? 0n, c = closing.get(id) ?? 0n, m = mv.get(id);
      const received = m?.received ?? 0n, refunded = m?.refunded ?? 0n, forfeited = m?.forfeited ?? 0n;
      // phần còn lại của biến động: cọc cấn trừ khi khách nhận phòng (và các khoản khác ghi trước ngày đến)
      const applied = o + received - refunded - forfeited - c;
      tot.opening += o; tot.received += received; tot.refunded += refunded; tot.forfeited += forfeited; tot.applied += applied; tot.closing += c;
      const r = info.get(id);
      return { reservationId: id, code: r?.code ?? '', guest: r?.guest.fullName ?? '', status: r?.status ?? '', checkIn: r ? fromDbDate(r.checkIn) : '', opening: o.toString(), received: received.toString(), refunded: refunded.toString(), forfeited: forfeited.toString(), applied: applied.toString(), closing: c.toString() };
    }).filter((r) => [r.opening, r.received, r.refunded, r.forfeited, r.applied, r.closing].some((x) => x !== '0'));
    rows.sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : a.code.localeCompare(b.code)));
    const gl = periodTo ? await depositGlBalanceTx(db as unknown as Tx, propertyId, periodTo as IsoDate) : 0n;
    const live = await heldDepositsTx(db as unknown as Tx, propertyId);
    const liveTotal = [...live.values()].reduce((s, x) => s + x, 0n);
    return {
      propertyId, from, to,
      openingDate: openNa ? fromDbDate(openNa) : null,
      closingDate: periodTo,
      rows,
      totals: Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, v.toString()])),
      gl: { account: DEPOSIT_ACCOUNT, partner: DEPOSIT_PARTNER, balance: gl.toString(), difference: (tot.closing - gl).toString(), matched: tot.closing === gl },
      live: { held: liveTotal.toString(), reservations: live.size, note: 'Số cọc đang giữ lúc này, gồm cả phát sinh chưa qua Kiểm toán đêm' },
    };
  }
}

@Controller()
export class DepositLedgerController {
  constructor(private readonly svc: DepositLedgerService) {}

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'param:propertyId')
  @Get('properties/:propertyId/deposit-ledger')
  report(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.svc.report(propertyId, from as IsoDate, to as IsoDate);
  }
}
