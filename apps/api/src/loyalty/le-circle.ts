import { ReservationStatus, type Prisma, type PrismaClient } from '@lc/db';
import { LE_CIRCLE_LABEL, leCircleConfig, leCircleNext, leCircleTier, type LeCircleTier } from '@lc/shared';

type Db = PrismaClient | Prisma.TransactionClient;
const DAY = 86_400_000;

export type LeCircleStatus = {
  tier: LeCircleTier | null; label: string | null; discountBp: number; stays: number; nights: number;
  windowMonths: number; since: string; next: { tier: LeCircleTier; staysLeft: number; nightsLeft: number } | null;
};

/**
 * Hạng Le Circle của một khách: đếm lần lưu trú đã trả phòng (không tính khách mời / nội bộ) trong cửa sổ gần đây,
 * gồm cả hồ sơ trùng đã gộp vào hồ sơ này.
 */
export async function leCircleStatus(db: Db, guestId: string, now = new Date(), env: Record<string, string | undefined> = process.env): Promise<LeCircleStatus> {
  const cfg = leCircleConfig(env);
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - cfg.windowMonths, now.getUTCDate()));
  const merged = await db.guest.findMany({ where: { mergedIntoId: guestId }, select: { id: true } });
  const rows = await db.reservation.findMany({
    where: { guestId: { in: [guestId, ...merged.map((g) => g.id)] }, status: ReservationStatus.CHECKED_OUT, houseUse: false, checkOut: { gte: since } },
    select: { checkIn: true, checkOut: true },
  });
  const stats = { stays: rows.length, nights: rows.reduce((a, r) => a + Math.max(0, Math.round((r.checkOut.getTime() - r.checkIn.getTime()) / DAY)), 0) };
  const tier = leCircleTier(stats, cfg);
  return {
    tier, label: tier ? LE_CIRCLE_LABEL[tier] : null, discountBp: tier ? cfg.discountBp[tier] : 0, ...stats,
    windowMonths: cfg.windowMonths, since: since.toISOString().slice(0, 10), next: leCircleNext(stats, cfg),
  };
}

/** Dòng ghi chú trên đặt phòng web để lễ tân áp giảm khi nhận phòng (sau khi đối chiếu giấy tờ). */
export const leCircleNote = (s: LeCircleStatus) =>
  s.tier ? `[Le Circle ${s.label} −${s.discountBp / 100}% tiền phòng: đối chiếu giấy tờ khi nhận phòng rồi áp giảm; không cộng dồn ưu đãi khác]` : null;
