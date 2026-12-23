import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentMethod } from '@lc/db';
import { CLEARING_ACCOUNTS, fmtDate, fmtDateTime, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { LedgerService } from '../accounting/ledger.service';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

/** Tài khoản phí thẻ, phí ví (mặc định 6427 chi phí dịch vụ mua ngoài) và tài khoản ngân hàng nhận tiền (1121) */
export const mdrAccounts = () => ({ expense: process.env.MDR_EXPENSE_ACCOUNT || '6427', bank: process.env.MDR_BANK_ACCOUNT || '1121' });
const CLEARING_METHODS: PaymentMethod[] = [PaymentMethod.CARD, PaymentMethod.EWALLET];

const mask = (s: string | null | undefined, keep = 4) => (s ? (s.length <= keep ? s : '•'.repeat(Math.min(8, s.length - keep)) + s.slice(-keep)) : null);

/**
 * Phase 58: đối soát tiền thẻ, ví điện tử và hồ sơ chứng cứ khi khách khiếu nại thẻ (chargeback).
 * Folio ghi đủ số khách trả. Kiểm toán đêm ghi Nợ 13881 (thẻ) / 13882 (ví) / Có 131. Khi tiền về ngân hàng, kế toán đối soát:
 * Nợ 1121 số thực nhận, Nợ 6427 phí / Có 1388x số khách trả. Hoàn tiền cho khách: ngân hàng trừ lại thì Nợ 1388x / Có 1121.
 * Khoản thu đã chốt thẳng vào 1121 trước khi tách tài khoản: chỉ ghi phần phí Nợ 6427 / Có 1121 như cũ.
 */
@Injectable()
export class CardsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  /** Các lần Kiểm toán đêm đã ghi tiền thẻ, ví qua 1388x (lần chốt trước khi tách tài khoản không có trong tập này) */
  private async clearingAudits(db: Pick<PrismaService, 'journalLine'>, ids: (string | null)[]) {
    const nightAuditId = { in: [...new Set(ids.filter((x): x is string => !!x))] };
    const accts = { in: Object.values(CLEARING_ACCOUNTS) };
    const rows = await db.journalLine.findMany({ where: { nightAuditId, OR: [{ debitAccount: accts }, { creditAccount: accts }] }, select: { nightAuditId: true, debitAccount: true, creditAccount: true } });
    return new Set(rows.flatMap((r) => [`${r.nightAuditId}|${r.debitAccount}`, `${r.nightAuditId}|${r.creditAccount}`]));
  }
  /** Khoản thu nằm ở 1388x: chưa Kiểm toán đêm (sẽ ghi vào 1388x) hoặc đã ghi 1388x */
  private viaClearing(audits: Set<string>, p: { method: string; nightAuditId: string | null }) {
    return !p.nightAuditId || audits.has(`${p.nightAuditId}|${CLEARING_ACCOUNTS[p.method]}`);
  }

  async list(propertyId: string, from: IsoDate, to: IsoDate) {
    const rows = await this.prisma.payment.findMany({
      where: { propertyId, method: { in: CLEARING_METHODS }, amount: { not: 0n }, businessDate: { gte: toDbDate(from), lte: toDbDate(to) } },
      orderBy: [{ businessDate: 'asc' }, { createdAt: 'asc' }],
      include: { cardSettlement: true, folio: { select: { reservation: { select: { code: true } } } } },
    });
    const [reversals, originals] = await Promise.all([
      this.prisma.payment.findMany({ where: { reversalOfId: { in: rows.map((r) => r.id) } }, select: { reversalOfId: true } }),
      this.prisma.payment.findMany({ where: { id: { in: rows.flatMap((r) => r.reversalOfId ?? []) } }, select: { id: true, method: true, nightAuditId: true, cardSettlement: { select: { id: true } } } }),
    ]);
    const reversed = new Set(reversals.map((r) => r.reversalOfId));
    const orig = new Map(originals.map((o) => [o.id, o]));
    const audits = await this.clearingAudits(this.prisma, [...rows, ...originals].map((r) => r.nightAuditId));
    return rows
      // khoản hoàn chỉ hiện khi ngân hàng còn phải trừ lại; huỷ thu trước khi tiền về thì hai dòng tự triệt tiêu trên 1388x
      .filter((p) => p.amount > 0n || p.cardSettlement || (this.viaClearing(audits, p) && this.refundDue(audits, p.reversalOfId ? orig.get(p.reversalOfId) : null)))
      .map((p) => ({
        id: p.id, businessDate: fromDbDate(p.businessDate), method: p.method, reservation: p.folio.reservation?.code ?? null, cardScheme: p.cardScheme, reference: mask(p.reference),
        gross: p.amount, mdrFeeEstimate: p.mdrFeeEstimate, reversed: reversed.has(p.id) && !p.cardSettlement,
        account: this.viaClearing(audits, p) ? CLEARING_ACCOUNTS[p.method] : mdrAccounts().bank,
        settlement: p.cardSettlement ? { mdrFee: p.cardSettlement.mdrFee, netSettled: p.cardSettlement.netSettled, settledOn: fromDbDate(p.cardSettlement.settledOn), bankRef: p.cardSettlement.bankRef } : null,
      }));
  }

  /** Khoản hoàn cần ngân hàng trừ lại: hoàn riêng, hoặc huỷ một khoản mà tiền đã vào 1121 (đã đối soát, hay chốt thẳng 1121 trước đây) */
  private refundDue(audits: Set<string>, original: { method: string; nightAuditId: string | null; cardSettlement: { id: string } | null } | null | undefined) {
    return !original || !!original.cardSettlement || !this.viaClearing(audits, original);
  }

  async settle(paymentId: string, dto: { netSettled: string; settledOn: string; bankRef?: string }, u: AuthUser) {
    const entered = BigInt(dto.netSettled);
    return this.prisma.serializable(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { cardSettlement: true } });
      if (!p) throw new NotFoundException('Không có khoản thu');
      if (!CLEARING_METHODS.includes(p.method) || p.amount === 0n) throw new BadRequestException('Chỉ đối soát khoản thu, khoản hoàn bằng thẻ hoặc ví điện tử');
      if (p.cardSettlement) throw new ConflictException('Khoản này đã đối soát');
      if (await tx.payment.findFirst({ where: { reversalOfId: p.id } })) throw new ConflictException('Khoản thu đã bị huỷ, không đối soát');
      if (dto.settledOn < fromDbDate(p.businessDate)) throw new BadRequestException('Ngày báo có trước ngày thu');
      const original = p.reversalOfId ? await tx.payment.findUnique({ where: { id: p.reversalOfId }, select: { method: true, nightAuditId: true, cardSettlement: { select: { id: true } } } }) : null;
      const audits = await this.clearingAudits(tx as never, [p.nightAuditId, original?.nightAuditId ?? null]);
      const clearing = this.viaClearing(audits, p);
      const refund = p.amount < 0n;
      if (refund && !(clearing && this.refundDue(audits, original))) throw new BadRequestException('Khoản hoàn này không cần đối soát');
      if (refund && entered !== -p.amount) throw new BadRequestException('Khoản hoàn: số ngân hàng trừ lại phải bằng số đã hoàn cho khách');
      if (entered > p.amount && !refund) throw new BadRequestException('Số ngân hàng báo có lớn hơn số khách trả: kiểm tra lại sao kê');
      const net = refund ? p.amount : entered;
      const fee = p.amount - net;
      const maxBp = Number(process.env.MDR_MAX_BP ?? 500);
      if (fee * 10000n > p.amount * BigInt(maxBp) && !refund) throw new BadRequestException(`Phí ${fee.toString()} vượt ${maxBp / 100}% số tiền: kiểm tra lại (có thể là hoàn tiền hoặc chargeback, không phải phí)`);
      const acc = mdrAccounts();
      const pending = CLEARING_ACCOUNTS[p.method];
      const what = p.method === PaymentMethod.CARD ? `thẻ${p.cardScheme ? ` ${p.cardScheme}` : ''}` : 'ví điện tử';
      const tail = `${fmtDate(fromDbDate(p.businessDate))}${dto.bankRef ? `, sao kê ${dto.bankRef}` : ''}`;
      const base = { postingDate: dto.settledOn as IsoDate, propertyId: p.propertyId, source: 'CARD_MDR', sourceRef: `MDR:${p.id}`, actor: u.username };
      const feeLine = { account: acc.expense, debit: fee, usaliDept: 'AG' };
      const e = refund
        ? await this.ledger.postTx(tx, { ...base, voucherType: 'BN', description: `Ngân hàng trừ tiền hoàn ${what} ngày ${tail}`, lines: [{ account: pending, debit: -net }, { account: acc.bank, credit: -net }] })
        : clearing
          ? await this.ledger.postTx(tx, { ...base, voucherType: 'BC', description: `Tiền ${what} về ngân hàng, khoản thu ${tail}`, lines: [{ account: acc.bank, debit: net }, feeLine, { account: pending, credit: p.amount }] })
          : fee > 0n
            ? await this.ledger.postTx(tx, { ...base, voucherType: 'BN', description: `Phí ${what} khoản thu ${tail}`, lines: [feeLine, { account: acc.bank, credit: fee }] })
            : null;
      const s = await tx.cardSettlement.create({ data: { paymentId: p.id, propertyId: p.propertyId, gross: p.amount, mdrFee: fee, netSettled: net, settledOn: toDbDate(dto.settledOn as IsoDate), bankRef: dto.bankRef ?? null, glEntryId: e?.id ?? null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'card.settle', entity: 'payment', entityId: p.id, after: { method: p.method, gross: p.amount, mdrFee: fee, netSettled: net, settledOn: dto.settledOn, voucherNo: e?.voucherNo ?? null } });
      return { ...s, voucherNo: e?.voucherNo ?? null };
    });
  }

  /** Hồ sơ chứng cứ cho ngân hàng khi khách khiếu nại giao dịch thẻ: không có số giấy tờ đầy đủ, không có số thẻ */
  async evidence(reservationId: string, u: AuthUser) {
    const r = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        property: { select: { name: true, address: true } },
        guest: { select: { id: true, fullName: true, nationality: true, idType: true, idNumber: true, email: true, phone: true } },
        ratePlan: { select: { code: true, name: true, refundable: true, cancelFreeDays: true, cancelFeeNights: true, noShowFeeNights: true } },
        rooms: { select: { ratePerNight: true, room: { select: { number: true, roomType: { select: { name: true } } } } } },
        folios: { select: { id: true, label: true, lines: { orderBy: { createdAt: 'asc' }, select: { businessDate: true, description: true, department: true, gross: true, type: true } }, payments: { orderBy: { createdAt: 'asc' }, select: { id: true, businessDate: true, createdAt: true, method: true, amount: true, cardScheme: true, reference: true, createdBy: true } } } },
        agent: { select: { name: true } },
      },
    });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    const folioIds = r.folios.map((f) => f.id);
    const [logs, keys] = await Promise.all([
      this.prisma.auditLog.findMany({ where: { OR: [{ entity: 'reservation', entityId: r.id }, { entity: 'guest', entityId: r.guest.id }, { entity: 'folio', entityId: { in: folioIds } }, { entity: 'payment', entityId: { in: r.folios.flatMap((f) => f.payments.map((p) => p.id)) } }] }, orderBy: { at: 'asc' }, select: { at: true, actor: true, action: true, actorType: true } }),
      this.prisma.keyCredential.findMany({ where: { reservationId: r.id }, orderBy: { issuedAt: 'asc' }, select: { roomNumber: true, kind: true, provider: true, validFrom: true, validUntil: true, issuedAt: true, issuedBy: true, revokedAt: true, revokeReason: true } }),
    ]);
    const at = (a: string) => logs.find((l) => l.action === a)?.at ?? null;
    const out = {
      generatedAt: fmtDateTime(new Date()), generatedBy: u.username,
      property: r.property,
      reservation: {
        code: r.code, status: r.status, channel: r.channel, agent: r.agent?.name ?? null, createdAt: fmtDateTime(r.createdAt),
        checkIn: fmtDate(fromDbDate(r.checkIn)), checkOut: fmtDate(fromDbDate(r.checkOut)), adults: r.adults, children: r.children,
        rooms: r.rooms.map((x) => ({ room: x.room.number, type: x.room.roomType.name, ratePerNight: x.ratePerNight.toString() })),
        actualCheckIn: at('reservation.check_in') ? fmtDateTime(at('reservation.check_in')!) : null,
        actualCheckOut: at('reservation.check_out') ? fmtDateTime(at('reservation.check_out')!) : null,
      },
      guest: { fullName: r.guest.fullName, nationality: r.guest.nationality, idType: r.guest.idType, idNumber: mask(r.guest.idNumber), email: r.guest.email ? r.guest.email.replace(/^(.).*(@.*)$/, '$1•••$2') : null, phone: mask(r.guest.phone, 3) },
      terms: r.ratePlan
        ? { ratePlan: `${r.ratePlan.code} ${r.ratePlan.name}`, refundable: r.ratePlan.refundable, policy: r.ratePlan.refundable ? `Huỷ miễn phí trước ngày đến ${r.ratePlan.cancelFreeDays} ngày; huỷ muộn thu ${r.ratePlan.cancelFeeNights} đêm; không đến thu ${r.ratePlan.noShowFeeNights} đêm` : 'Không hoàn huỷ (non-refundable)' }
        : null,
      keys: keys.map((k) => ({ ...k, validFrom: fmtDateTime(k.validFrom), validUntil: fmtDateTime(k.validUntil), issuedAt: fmtDateTime(k.issuedAt), revokedAt: k.revokedAt ? fmtDateTime(k.revokedAt) : null })),
      folios: r.folios.map((f) => ({
        label: f.label,
        lines: f.lines.map((l) => ({ date: fmtDate(fromDbDate(l.businessDate)), description: l.description, department: l.department, type: l.type, gross: l.gross.toString() })),
        payments: f.payments.map((p) => ({ date: fmtDate(fromDbDate(p.businessDate)), at: fmtDateTime(p.createdAt), method: p.method, cardScheme: p.cardScheme, reference: mask(p.reference), amount: p.amount.toString(), by: p.createdBy })),
      })),
      timeline: logs.map((l) => ({ at: fmtDateTime(l.at), actor: l.actor, action: l.action, actorType: l.actorType })),
      notes: ['Hệ thống chưa có chữ ký điện tử trên phiếu đăng ký: thời điểm nhận phòng lấy từ nhật ký không sửa được (chuỗi băm).', keys.some((k) => k.provider !== 'NONE') ? 'Thẻ phòng theo hệ thống khoá cửa.' : 'Chưa nối khoá cửa: thời điểm cấp / thu hồi thẻ phòng là ghi nhận của lễ tân, chưa có nhật ký mở cửa.'],
    };
    await this.audit.log(this.prisma as never, { actor: u.username, propertyId: r.propertyId, action: 'reservation.chargeback_evidence', entity: 'reservation', entityId: r.id, sensitive: true });
    return out;
  }
}
