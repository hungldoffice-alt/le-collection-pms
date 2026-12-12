import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentMethod } from '@lc/db';
import { fmtDate, fmtDateTime, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { LedgerService } from '../accounting/ledger.service';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

/** Tài khoản phí cà thẻ (mặc định 6427 chi phí dịch vụ mua ngoài) và tài khoản ngân hàng nhận tiền thẻ (1121) */
export const mdrAccounts = () => ({ expense: process.env.MDR_EXPENSE_ACCOUNT || '6427', bank: process.env.MDR_BANK_ACCOUNT || '1121' });

const mask = (s: string | null | undefined, keep = 4) => (s ? (s.length <= keep ? s : '•'.repeat(Math.min(8, s.length - keep)) + s.slice(-keep)) : null);

/**
 * Phase 58: tách phí cà thẻ khỏi doanh thu, hồ sơ chứng cứ khi khách khiếu nại thẻ (chargeback).
 * Folio ghi đủ số khách trả (Night Audit Nợ 1121 / Có 131). Khi ngân hàng báo có số thực nhận, kế toán đối soát:
 * phí = số khách trả − số thực nhận, ghi Nợ 6427 / Có 1121 ở ngày báo có; khoản thu đã chốt không bị sửa.
 */
@Injectable()
export class CardsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  async list(propertyId: string, from: IsoDate, to: IsoDate) {
    const rows = await this.prisma.payment.findMany({
      where: { propertyId, method: PaymentMethod.CARD, amount: { gt: 0n }, businessDate: { gte: toDbDate(from), lte: toDbDate(to) }, reversalOfId: null },
      orderBy: { businessDate: 'asc' },
      include: { cardSettlement: true, folio: { select: { reservation: { select: { code: true } } } } },
    });
    const reversed = new Set((await this.prisma.payment.findMany({ where: { reversalOfId: { in: rows.map((r) => r.id) } }, select: { reversalOfId: true } })).map((r) => r.reversalOfId));
    return rows.map((p) => ({
      id: p.id, businessDate: fromDbDate(p.businessDate), reservation: p.folio.reservation?.code ?? null, cardScheme: p.cardScheme, reference: mask(p.reference),
      gross: p.amount, mdrFeeEstimate: p.mdrFeeEstimate, reversed: reversed.has(p.id),
      settlement: p.cardSettlement ? { mdrFee: p.cardSettlement.mdrFee, netSettled: p.cardSettlement.netSettled, settledOn: fromDbDate(p.cardSettlement.settledOn), bankRef: p.cardSettlement.bankRef } : null,
    }));
  }

  async settle(paymentId: string, dto: { netSettled: string; settledOn: string; bankRef?: string }, u: AuthUser) {
    const net = BigInt(dto.netSettled);
    return this.prisma.serializable(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { cardSettlement: true } });
      if (!p) throw new NotFoundException('Không có khoản thu');
      if (p.method !== PaymentMethod.CARD || p.amount <= 0n || p.reversalOfId) throw new BadRequestException('Chỉ đối soát khoản thu thẻ (số dương)');
      if (p.cardSettlement) throw new ConflictException('Khoản thu thẻ này đã đối soát');
      if (await tx.payment.findFirst({ where: { reversalOfId: p.id } })) throw new ConflictException('Khoản thu đã bị huỷ, không đối soát');
      if (net > p.amount) throw new BadRequestException('Số ngân hàng báo có lớn hơn số khách trả: kiểm tra lại sao kê');
      if (dto.settledOn < fromDbDate(p.businessDate)) throw new BadRequestException('Ngày báo có trước ngày thu');
      const fee = p.amount - net;
      const maxBp = Number(process.env.MDR_MAX_BP ?? 500);
      if (fee * 10000n > p.amount * BigInt(maxBp)) throw new BadRequestException(`Phí ${fee.toString()} vượt ${maxBp / 100}% số tiền: kiểm tra lại (có thể là hoàn tiền hoặc chargeback, không phải phí)`);
      const acc = mdrAccounts();
      const e = fee > 0n
        ? await this.ledger.postTx(tx, { voucherType: 'BN', postingDate: dto.settledOn as IsoDate, propertyId: p.propertyId, description: `Phí cà thẻ ${p.cardScheme ?? ''} khoản thu ${fmtDate(fromDbDate(p.businessDate))}${dto.bankRef ? `, sao kê ${dto.bankRef}` : ''}`.replace('  ', ' '), source: 'CARD_MDR', sourceRef: `MDR:${p.id}`, actor: u.username, lines: [{ account: acc.expense, debit: fee, usaliDept: 'AG' }, { account: acc.bank, credit: fee }] })
        : null;
      const s = await tx.cardSettlement.create({ data: { paymentId: p.id, propertyId: p.propertyId, gross: p.amount, mdrFee: fee, netSettled: net, settledOn: toDbDate(dto.settledOn as IsoDate), bankRef: dto.bankRef ?? null, glEntryId: e?.id ?? null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'card.settle', entity: 'payment', entityId: p.id, after: { gross: p.amount, mdrFee: fee, netSettled: net, settledOn: dto.settledOn, voucherNo: e?.voucherNo ?? null } });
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
