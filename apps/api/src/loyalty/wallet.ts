import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Payment } from '@lc/db';
import { allocateRedemption, burnVelocityReason, fromDbDate, phoneE164 } from '@lc/shared';
import { burnedTodayTx, loyaltyVelocityCaps } from './velocity';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 131: phần ví điểm thưởng chạy trong giao dịch thanh toán folio (không phụ thuộc kế toán để tránh vòng phụ thuộc).
 * Bút toán bù trừ giữa cơ sở do LoyaltyService ghi sổ sau (loyalty_clearings.posted_at).
 */

/** Khách của folio: khách thành viên gắn trên bill lẻ, hoặc khách đứng tên đặt phòng; đi theo hồ sơ đã gộp */
export async function folioMemberTx(tx: Pick<Tx, 'folio' | 'guest'>, folioId: string): Promise<string | null> {
  const f = await tx.folio.findUnique({ where: { id: folioId }, select: { guestId: true, reservation: { select: { guestId: true } } } });
  let id = f?.guestId ?? f?.reservation?.guestId ?? null;
  for (let i = 0; id && i < 5; i++) {
    const g = await tx.guest.findUnique({ where: { id }, select: { mergedIntoId: true } });
    if (!g?.mergedIntoId) break;
    id = g.mergedIntoId;
  }
  return id;
}

export interface LoyaltyPlan {
  walletId: string | null;
  /** thu: phân bổ theo lô; huỷ thu: trả về đúng lô đã trừ */
  parts: { lotId: string; earnPropertyId: string; points: bigint; value: bigint }[];
  /** Phase 157: vượt trần dùng điểm trong ngày nhưng được người có LOY.VELOCITY cho phép */
  velocityOverride?: string;
}

/** Kiểm trước khi ghi khoản LOYALTY: khoá ví, đủ điểm còn hạn; huỷ thu thì trả lại đúng các lô đã trừ */
export async function checkLoyaltyTx(tx: Tx, a: { folioId: string; amount: bigint; reversalOfId?: string; businessDate: Date; velocityOverride?: boolean }): Promise<LoyaltyPlan> {
  if (a.reversalOfId) {
    const orig = await tx.loyaltyRedemption.findMany({ where: { paymentId: a.reversalOfId }, include: { lot: { select: { earnPropertyId: true, walletId: true } } } });
    if (!orig.length) throw new ConflictException('Khoản thu gốc không trừ điểm thưởng');
    if (orig.reduce((s, r) => s + r.value, 0n) !== -a.amount) throw new ConflictException('Huỷ thu điểm thưởng phải đúng bằng khoản thu gốc');
    await tx.$queryRaw`SELECT id FROM loyalty_wallets WHERE id = ${orig[0].lot.walletId}::uuid FOR UPDATE`;
    return { walletId: orig[0].lot.walletId, parts: orig.map((r) => ({ lotId: r.lotId, earnPropertyId: r.lot.earnPropertyId, points: -r.points, value: -r.value })) };
  }
  if (a.amount <= 0n) throw new BadRequestException('Hoàn điểm thưởng: huỷ đúng khoản thu bằng điểm');
  const guestId = await folioMemberTx(tx, a.folioId);
  if (!guestId) throw new BadRequestException('Folio chưa gắn khách thành viên nên không dùng được điểm thưởng');
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM loyalty_wallets WHERE guest_id = ${guestId}::uuid FOR UPDATE`;
  if (!rows.length) throw new ConflictException('Khách chưa có điểm thưởng');
  // Phase 157: trần dùng điểm theo ngày (ví đã khoá nên đếm không bị chạy đua)
  const why = burnVelocityReason(await burnedTodayTx(tx, rows[0].id), a.amount, loyaltyVelocityCaps());
  if (why && !a.velocityOverride) throw new ConflictException({ code: 'LOYALTY_VELOCITY_CAP', message: `${why.replace(/(\d{4,}) ₫/g, (_, n) => `${BigInt(n).toLocaleString('vi-VN')} ₫`)}. Quản lý có quyền duyệt trần điểm thưởng cho phép kèm lý do.` });
  const lots = await tx.loyaltyLot.findMany({
    where: { walletId: rows[0].id, remainingPoints: { gt: 0n }, OR: [{ expiresOn: null }, { expiresOn: { gte: a.businessDate } }] },
    orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
  });
  try {
    const parts = allocateRedemption(lots.map((l) => ({ id: l.id, remainingPoints: l.remainingPoints, pointValue: l.pointValue, earnPropertyId: l.earnPropertyId, expiresOn: l.expiresOn ? fromDbDate(l.expiresOn) : null })), a.amount);
    return { walletId: rows[0].id, parts, velocityOverride: why ?? undefined };
  } catch (e) {
    throw new ConflictException((e as Error).message.replace(/(\d+) VND/, (_, n) => `${BigInt(n).toLocaleString('vi-VN')} ₫`));
  }
}

/** Sau khi ghi khoản thanh toán: ghi lượt dùng từng lô, trừ / trả điểm, và bút toán bù trừ chờ ghi sổ khi lô tích ở cơ sở khác */
export async function applyLoyaltyTx(tx: Tx, plan: LoyaltyPlan, p: Payment) {
  const redeemProp = await tx.property.findUniqueOrThrow({ where: { id: p.propertyId }, select: { organizationId: true } });
  for (const part of plan.parts) {
    const lot = await tx.loyaltyLot.findUniqueOrThrow({ where: { id: part.lotId } });
    const remaining = lot.remainingPoints - part.points;
    if (remaining < 0n || remaining > lot.points) throw new ConflictException('Số điểm còn lại của lô không hợp lệ');
    await tx.loyaltyLot.update({ where: { id: lot.id }, data: { remainingPoints: remaining } });
    const r = await tx.loyaltyRedemption.create({ data: { lotId: lot.id, paymentId: p.id, redeemPropertyId: p.propertyId, points: part.points, value: part.value } });
    if (lot.earnPropertyId !== p.propertyId) {
      const earnProp = await tx.property.findUniqueOrThrow({ where: { id: lot.earnPropertyId }, select: { organizationId: true } });
      await tx.loyaltyClearing.create({ data: { redemptionId: r.id, fromPropertyId: lot.earnPropertyId, toPropertyId: p.propertyId, amount: part.value, crossEntity: (earnProp.organizationId ?? null) !== (redeemProp.organizationId ?? null) } });
    }
  }
}

/** Khách thành viên theo số điện thoại (một hồ sơ chưa gộp, chưa ẩn danh) để gắn vào bill lẻ */
export async function memberByPhoneTx(tx: Pick<Tx, 'guest'>, phone: string): Promise<string> {
  const p = phoneE164(phone);
  if (!p) throw new BadRequestException('Số điện thoại thành viên không hợp lệ');
  const gs = await tx.guest.findMany({ where: { phoneE164: p, mergedIntoId: null, anonymizedAt: null }, select: { id: true }, take: 2 });
  if (!gs.length) throw new BadRequestException('Không có khách thành viên với số điện thoại này');
  if (gs.length > 1) throw new ConflictException('Có nhiều hồ sơ khách cùng số điện thoại: gộp hồ sơ trước khi gắn');
  return gs[0].id;
}
