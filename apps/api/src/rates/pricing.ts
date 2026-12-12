import { BadRequestException } from '@nestjs/common';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';
import { yieldNightly } from './yield';

/** Các đêm của kỳ lưu trú [checkIn, checkOut) */
export function stayNights(checkIn: string, checkOut: string): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = checkIn as IsoDate; d < checkOut; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * Giá từng đêm của một hạng phòng theo mã giá: lấy khoảng giá theo mùa chứa đêm đó,
 * đêm nào chưa khai giá thì dùng giá gốc của hạng phòng.
 */
export async function planNightlyRates(tx: Tx, ratePlanId: string, roomTypeId: string, nights: IsoDate[]) {
  if (!nights.length) return [] as { night: IsoDate; rate: bigint; seasonal: boolean; yieldBp: number; yieldRuleId: string | null }[];
  const rt = await tx.roomType.findUniqueOrThrow({ where: { id: roomTypeId } });
  const prices = await tx.ratePlanPrice.findMany({ where: { ratePlanId, roomTypeId, fromDate: { lte: toDbDate(nights[nights.length - 1]) }, toDate: { gte: toDbDate(nights[0]) } } });
  const base = nights.map((night) => {
    const p = prices.find((x) => fromDbDate(x.fromDate) <= night && fromDbDate(x.toDate) >= night);
    return { night, rate: p ? p.price : rt.baseRate, seasonal: !!p };
  });
  // Phase 57: điều chỉnh theo công suất (không có quy tắc thì giữ nguyên)
  return yieldNightly(tx, rt, base);
}

/** Kiểm tra mã giá dùng được cho cơ sở */
export async function assertPlan(tx: Tx, ratePlanId: string, propertyId: string) {
  const plan = await tx.ratePlan.findUnique({ where: { id: ratePlanId } });
  if (!plan || plan.propertyId !== propertyId) throw new BadRequestException('Mã giá không thuộc cơ sở này');
  if (!plan.isActive) throw new BadRequestException(`Mã giá ${plan.code} đã ngừng bán`);
  return plan;
}
