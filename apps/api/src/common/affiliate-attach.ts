import { affiliateCommissionAmount, normalizeReferralCode } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';
import type { AuditService } from './audit.service';

/**
 * Phase 134: đặt phòng có mã giới thiệu của cộng tác viên đang hoạt động thì ghi hoa hồng "chờ ghi nhận" (PENDING_ACCRUAL),
 * ước tính = tiền phòng dự kiến × tỷ lệ. Không ghi khi đặt phòng qua đại lý / OTA (đã có hoa hồng đại lý) hoặc phòng nội bộ.
 * Số tiền chốt khi khách trả phòng và thanh toán đủ (AffiliatesService.evaluate).
 */
export async function attachAffiliateTx(tx: Tx, audit: AuditService, r: { reservationId: string; propertyId: string; referralCode?: string | null; agentId?: string | null; houseUse?: boolean; actor?: string }) {
  const code = normalizeReferralCode(r.referralCode);
  if (!code || r.agentId || r.houseUse) return null;
  const a = await tx.affiliate.findUnique({ where: { code } });
  if (!a || !a.isActive || (a.propertyId && a.propertyId !== r.propertyId)) return null;
  const rooms = await tx.reservationRoom.findMany({ where: { reservationId: r.reservationId }, select: { ratePerNight: true, nightRates: { select: { rate: true } }, reservation: { select: { checkIn: true, checkOut: true } } } });
  let est = 0n;
  for (const rr of rooms) {
    if (rr.nightRates.length) est += rr.nightRates.reduce((s, n) => s + n.rate, 0n);
    else est += rr.ratePerNight * BigInt(Math.max(1, Math.round((rr.reservation.checkOut.getTime() - rr.reservation.checkIn.getTime()) / 86_400_000)));
  }
  const c = await tx.affiliateCommission.create({ data: { affiliateId: a.id, reservationId: r.reservationId, propertyId: r.propertyId, bp: a.commissionBp, estimate: affiliateCommissionAmount(est, a.commissionBp) } });
  await audit.log(tx, { actor: r.actor, propertyId: r.propertyId, action: 'affiliate.commission_pending', entity: 'affiliate_commission', entityId: c.id, after: { affiliate: a.code, bp: a.commissionBp, estimate: c.estimate.toString() } });
  return c;
}
