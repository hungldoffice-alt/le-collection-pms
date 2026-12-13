import { LOYALTY_VELOCITY_DEFAULT, type VelocityCaps } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 157: trần tích / dùng điểm thưởng theo ngày (giờ Việt Nam) cho mỗi ví. Vượt trần tích thì điểm của folio bị giữ chờ
 * quản lý duyệt (loyalty_velocity_holds); vượt trần dùng thì khoản thu bằng điểm bị chặn (409 LOYALTY_VELOCITY_CAP) trừ khi
 * người có LOY.VELOCITY cho phép kèm lý do. 0 = không giới hạn.
 */
const big = (k: string, d: bigint) => {
  const v = process.env[k];
  return v && /^\d{1,15}$/.test(v.trim()) ? BigInt(v.trim()) : d;
};
const int = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isInteger(v) && v >= 0 ? v : d;
};
export const loyaltyVelocityCaps = (): VelocityCaps => ({
  earnMaxPoints: big('LOYALTY_DAILY_EARN_MAX_POINTS', LOYALTY_VELOCITY_DEFAULT.earnMaxPoints),
  earnMaxFolios: int('LOYALTY_DAILY_EARN_MAX_FOLIOS', LOYALTY_VELOCITY_DEFAULT.earnMaxFolios),
  burnMaxValue: big('LOYALTY_DAILY_BURN_MAX_VND', LOYALTY_VELOCITY_DEFAULT.burnMaxValue),
  burnMaxCount: int('LOYALTY_DAILY_BURN_MAX_COUNT', LOYALTY_VELOCITY_DEFAULT.burnMaxCount),
});

/** Đầu ngày Việt Nam (UTC+7) chứa thời điểm now */
export function vnDayStart(now = new Date()): Date {
  const d = new Date(now.getTime() + 7 * 3600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 7 * 3600_000);
}

/** Đã tích hôm nay: các lô điểm tạo trong ngày cộng điểm đang bị giữ tạo trong ngày */
export async function earnedTodayTx(tx: Pick<Tx, 'loyaltyLot' | 'loyaltyVelocityHold'>, walletId: string, now = new Date()) {
  const since = vnDayStart(now);
  const [lots, holds] = await Promise.all([
    tx.loyaltyLot.aggregate({ where: { walletId, createdAt: { gte: since } }, _count: true, _sum: { points: true } }),
    tx.loyaltyVelocityHold.aggregate({ where: { walletId, status: 'HELD', createdAt: { gte: since } }, _count: true, _sum: { points: true } }),
  ]);
  return { count: lots._count + holds._count, points: (lots._sum.points ?? 0n) + (holds._sum.points ?? 0n) };
}

/** Đã dùng hôm nay: số khoản thu bằng điểm (không tính khoản huỷ thu) và giá trị ròng */
export async function burnedTodayTx(tx: Pick<Tx, 'loyaltyRedemption'>, walletId: string, now = new Date()) {
  const rows = await tx.loyaltyRedemption.findMany({ where: { lot: { walletId }, createdAt: { gte: vnDayStart(now) } }, select: { paymentId: true, value: true } });
  const positive = new Set(rows.filter((r) => r.value > 0n).map((r) => r.paymentId));
  return { count: positive.size, value: rows.reduce((s, r) => s + r.value, 0n) };
}
