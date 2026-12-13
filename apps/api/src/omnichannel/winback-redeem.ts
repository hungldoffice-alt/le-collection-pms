import { BadRequestException, ConflictException } from '@nestjs/common';
import { channelKindOf, fmtDate, fromDbDate, isDirectKind, isWinbackCode } from '@lc/shared';
import type { AuditService } from '../common/audit.service';
import type { Tx } from '../prisma/prisma.service';

export interface WinbackUse {
  id: string;
  code: string;
  guestId: string;
}

/**
 * Phase 168: mã mời quay lại (WBxxxxxx) nhập ở ô mã khuyến mãi của đặt phòng. Đổi thành mã khuyến mãi của chương trình
 * (cơ sở phát mã, hoặc chương trình đang bật của cơ sở khách đặt lại), chỉ nhận cho kênh trực tiếp (không qua OTA / đại lý).
 * Gọi trước resolvePromotions trong ReservationsService.createTx; mã được khoá FOR UPDATE để hai đặt phòng không dùng cùng một mã.
 */
export async function resolveWinbackTx(tx: Tx, a: { propertyId: string; codes: string[] | undefined; channel: string; agentId?: string | null }): Promise<{ codes: string[]; offers: WinbackUse[] } | null> {
  const want = (a.codes ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean);
  const wb = want.filter(isWinbackCode);
  if (!wb.length) return null;
  const src = await tx.bookingSource.findUnique({ where: { propertyId_name: { propertyId: a.propertyId, name: a.channel } }, select: { kind: true } });
  if (a.agentId || !isDirectKind(channelKindOf(a.channel, src?.kind ?? null))) {
    throw new BadRequestException({ statusCode: 400, code: 'WINBACK_DIRECT_ONLY', message: 'Mã mời quay lại chỉ dùng cho đặt phòng trực tiếp (điện thoại, Zalo, website, khách đến thẳng), không dùng cho OTA hay đại lý' });
  }
  const prop = await tx.property.findUniqueOrThrow({ where: { id: a.propertyId }, select: { businessDate: true } });
  const today = fromDbDate(prop.businessDate);
  const here = await tx.winbackSetting.findUnique({ where: { propertyId: a.propertyId }, include: { promotion: { select: { code: true, isActive: true, archivedAt: true } } } });
  const out = want.filter((c) => !isWinbackCode(c));
  const offers: WinbackUse[] = [];
  for (const code of wb) {
    const [lock] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM winback_offers WHERE code = ${code} FOR UPDATE`;
    const o = lock ? await tx.winbackOffer.findUnique({ where: { id: lock.id }, include: { promotion: { select: { code: true, propertyId: true, isActive: true, archivedAt: true } } } }) : null;
    if (!o) throw new BadRequestException({ statusCode: 400, code: 'WINBACK_INVALID', message: `Không có mã mời quay lại ${code}` });
    if (o.status === 'REDEEMED') throw new ConflictException({ statusCode: 409, code: 'WINBACK_USED', message: `Mã ${code} đã được dùng` });
    if (o.status !== 'ISSUED' || fromDbDate(o.validUntil) < today) throw new ConflictException({ statusCode: 409, code: 'WINBACK_EXPIRED', message: `Mã ${code} đã hết hạn (dùng đến ${fmtDate(fromDbDate(o.validUntil))})` });
    // mã của cơ sở khác: áp chương trình đang bật của cơ sở khách đặt lại (khuyến mãi gắn theo cơ sở)
    const promo = o.promotion.propertyId === a.propertyId ? o.promotion : here?.enabled ? here.promotion : null;
    if (!promo || !promo.isActive || promo.archivedAt) throw new BadRequestException({ statusCode: 400, code: 'WINBACK_NOT_HERE', message: `Mã ${code} không áp được ở cơ sở này: cơ sở chưa bật chương trình mời quay lại` });
    out.push(promo.code);
    offers.push({ id: o.id, code, guestId: o.guestId });
  }
  return { codes: out, offers };
}

/** Sau khi đặt phòng đã có hồ sơ khách: mã phải của chính khách (hoặc hồ sơ đã gộp vào khách); đánh dấu đã dùng */
export async function redeemWinbackTx(tx: Tx, offers: WinbackUse[], a: { reservationId: string; guestId: string; propertyId: string; channel: string; actor?: string }, audit: Pick<AuditService, 'log'>) {
  for (const o of offers) {
    if (o.guestId !== a.guestId) {
      const g = await tx.guest.findUnique({ where: { id: o.guestId }, select: { mergedIntoId: true } });
      if (g?.mergedIntoId !== a.guestId) throw new ConflictException({ statusCode: 409, code: 'WINBACK_GUEST_MISMATCH', message: `Mã ${o.code} là mã riêng của một khách khác: chọn đúng hồ sơ khách cũ khi đặt` });
    }
    await tx.winbackOffer.update({ where: { id: o.id }, data: { status: 'REDEEMED', redeemedReservationId: a.reservationId, redeemedPropertyId: a.propertyId, redeemedAt: new Date(), redeemedChannel: a.channel } });
    await audit.log(tx, { actor: a.actor, propertyId: a.propertyId, action: 'winback.redeem', entity: 'reservation', entityId: a.reservationId, after: { code: o.code, channel: a.channel } });
  }
}
