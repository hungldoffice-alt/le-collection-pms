import { BadRequestException, ConflictException } from '@nestjs/common';
import { ReservationStatus } from '@lc/db';
import { promoRuleLimited, PROMO_REDEMPTION_RULE_LABEL, type PromoRedemptionRule } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';
import type { ResolvedPromo } from './promotions';

/** Phase 157: bật mặc định; 'off' = chỉ ghi lượt áp, không chặn */
export const promoGuardOn = () => (process.env.PROMO_IDENTITY_GUARD ?? 'on').toLowerCase() !== 'off';

/** Các hồ sơ khách trùng danh tính (cùng số giấy tờ chuẩn hoá hoặc cùng số điện thoại E.164), gồm hồ sơ đã gộp */
export async function identityGuestIdsTx(tx: Tx, ident: { phoneE164: string | null; idNumberNorm: string | null }): Promise<string[]> {
  const or = [...(ident.phoneE164 ? [{ phoneE164: ident.phoneE164 }] : []), ...(ident.idNumberNorm ? [{ idNumberNorm: ident.idNumberNorm }] : [])];
  if (!or.length) return [];
  const rows = await tx.guest.findMany({ where: { OR: or }, select: { id: true } });
  return rows.map((r) => r.id);
}

/**
 * Mã khuyến mãi có giới hạn (mỗi khách một lần / chỉ lần ở đầu tiên): đối chiếu danh tính trên mọi cơ sở, không theo hồ sơ khách.
 * - Mỗi khách một lần: đã có lượt áp mã này (đặt phòng chưa huỷ) với cùng số giấy tờ hoặc số điện thoại → 409 PROMO_IDENTITY_REUSED.
 * - Lần ở đầu tiên: đã từng nhận phòng / trả phòng ở bất kỳ cơ sở nào với cùng số giấy tờ hoặc số điện thoại → 409 PROMO_NOT_FIRST_STAY.
 * Ghi lượt áp kèm danh tính để lần sau đối chiếu và để lúc nhận phòng kiểm lại bằng giấy tờ đã xác minh.
 */
export async function assertPromoIdentityTx(
  tx: Tx,
  a: { promos: ResolvedPromo[]; reservationId: string; propertyId: string; guest: { id: string; phoneE164: string | null; idNumberNorm: string | null }; actor?: string },
) {
  const limited = a.promos.filter((p) => promoRuleLimited(p.redemptionRule));
  if (!limited.length) return [];
  const ident = { phoneE164: a.guest.phoneE164, idNumberNorm: a.guest.idNumberNorm };
  if (!ident.phoneE164 && !ident.idNumberNorm) throw new BadRequestException({ statusCode: 400, code: 'PROMO_IDENTITY_REQUIRED', message: `Mã ${limited.map((p) => p.code).join(', ')} chỉ áp khi có số điện thoại hoặc số giấy tờ của khách` });
  // khoá theo danh tính để hai đặt phòng cùng lúc không cùng lọt
  for (const k of [ident.phoneE164, ident.idNumberNorm].filter(Boolean)) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'promo-ident:' + k}))`;
  const guestIds = await identityGuestIdsTx(tx, ident);
  const out: { code: string; rule: string }[] = [];
  for (const p of limited) {
    const rule = p.redemptionRule as PromoRedemptionRule;
    if (promoGuardOn()) {
      if (rule === 'ONCE_PER_GUEST') {
        const used = await tx.$queryRaw<{ code: string }[]>`
          SELECT r.code FROM promo_redemptions pr JOIN reservations r ON r.id = pr.reservation_id
           WHERE pr.promotion_id = ${p.id}::uuid AND pr.reservation_id <> ${a.reservationId}::uuid AND r.status <> 'CANCELLED'
             AND ((${ident.phoneE164}::text IS NOT NULL AND pr.phone_e164 = ${ident.phoneE164}) OR (${ident.idNumberNorm}::text IS NOT NULL AND pr.id_number_norm = ${ident.idNumberNorm}))
           LIMIT 1`;
        if (used.length) throw new ConflictException({ statusCode: 409, code: 'PROMO_IDENTITY_REUSED', message: `Mã ${p.code} (${PROMO_REDEMPTION_RULE_LABEL[rule]}) khách này đã dùng ở đặt phòng ${used[0].code}` });
      } else if (rule === 'FIRST_STAY' && guestIds.length) {
        const prior = await tx.reservation.findFirst({ where: { guestId: { in: guestIds }, id: { not: a.reservationId }, status: { in: [ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] } }, select: { code: true } });
        if (prior) throw new ConflictException({ statusCode: 409, code: 'PROMO_NOT_FIRST_STAY', message: `Mã ${p.code} chỉ cho lần ở đầu tiên; khách đã ở (đặt phòng ${prior.code})` });
      }
    }
    await tx.promoRedemption.create({ data: { promotionId: p.id, code: p.code, rule, reservationId: a.reservationId, propertyId: a.propertyId, guestId: a.guest.id, phoneE164: ident.phoneE164, idNumberNorm: ident.idNumberNorm, createdBy: a.actor ?? null } });
    out.push({ code: p.code, rule });
  }
  return out;
}

/**
 * Lúc nhận phòng (giấy tờ đã quét / xác minh): kiểm lại lượt áp mã có giới hạn bằng số giấy tờ thật.
 * Trùng thì đánh dấu lượt áp (một lần) và trả danh sách để báo quản lý; không chặn nhận phòng.
 */
export async function recheckPromoAtCheckInTx(tx: Tx, reservationId: string) {
  const reds = await tx.promoRedemption.findMany({ where: { reservationId, flaggedAt: null } });
  if (!reds.length) return [];
  const r = await tx.reservation.findUnique({ where: { id: reservationId }, select: { guest: { select: { idNumberNorm: true, phoneE164: true, idVerifiedAt: true } } } });
  const idNorm = r?.guest.idVerifiedAt ? r.guest.idNumberNorm : null;
  const flagged: { code: string; reason: string }[] = [];
  for (const red of reds) {
    let reason: string | null = null;
    if (idNorm && red.rule === 'ONCE_PER_GUEST') {
      const other = await tx.$queryRaw<{ code: string }[]>`
        SELECT r.code FROM promo_redemptions pr JOIN reservations r ON r.id = pr.reservation_id
         WHERE pr.promotion_id = ${red.promotionId}::uuid AND pr.reservation_id <> ${reservationId}::uuid AND r.status <> 'CANCELLED'
           AND (pr.id_number_norm = ${idNorm} OR r.guest_id IN (SELECT id FROM guests WHERE id_number_norm = ${idNorm}))
         LIMIT 1`;
      if (other.length) reason = `Giấy tờ khách trùng với lượt dùng mã ${red.code} ở đặt phòng ${other[0].code}`;
    }
    if (idNorm && red.rule === 'FIRST_STAY') {
      const ids = await identityGuestIdsTx(tx, { phoneE164: null, idNumberNorm: idNorm });
      const prior = ids.length ? await tx.reservation.findFirst({ where: { guestId: { in: ids }, id: { not: reservationId }, status: { in: [ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] } }, select: { code: true } }) : null;
      if (prior) reason = `Giấy tờ khách đã có lần ở trước (đặt phòng ${prior.code}), không phải lần ở đầu tiên`;
    }
    if (reason) {
      await tx.promoRedemption.update({ where: { id: red.id }, data: { flaggedAt: new Date(), flagReason: reason } });
      flagged.push({ code: red.code, reason });
    }
  }
  return flagged;
}
