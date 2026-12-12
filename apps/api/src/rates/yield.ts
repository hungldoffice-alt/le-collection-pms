import { RoomNightKind } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { SELLABLE_ROOM, SOLD_NIGHT } from '../common/sellable';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 57: giá theo công suất. Quy tắc theo cơ sở (công suất toàn cơ sở) hoặc theo hạng phòng (công suất của hạng).
 * Đêm nằm trong khoảng khoá giá (sự kiện, lễ) thì không đổi. Giảm giá không bao giờ xuống dưới giá sàn hạng phòng;
 * hạng chưa đặt giá sàn thì quy tắc giảm không áp dụng.
 */
export interface YieldRuleLite { id: string; roomTypeId: string | null; minOccPct: number; maxOccPct: number; adjustBp: number; withinDays: number | null }

/** Chọn quy tắc: theo hạng phòng ưu tiên hơn theo cơ sở, rồi ngưỡng công suất cao hơn, rồi mức điều chỉnh lớn hơn */
export function pickRule(rules: YieldRuleLite[], occ: { property: number; type: number }, daysAhead: number) {
  const hit = rules.filter((r) => {
    const o = r.roomTypeId ? occ.type : occ.property;
    return o >= r.minOccPct && o < r.maxOccPct && (r.withinDays === null || daysAhead <= r.withinDays);
  });
  hit.sort((a, b) => Number(!!b.roomTypeId) - Number(!!a.roomTypeId) || b.minOccPct - a.minOccPct || Math.abs(b.adjustBp) - Math.abs(a.adjustBp));
  return hit[0] ?? null;
}

/** Áp điều chỉnh, làm tròn nghìn đồng, chặn dưới bởi giá sàn */
export function applyYield(rate: bigint, adjustBp: number, floor: bigint | null): { rate: bigint; applied: boolean } {
  if (adjustBp < 0 && !floor) return { rate, applied: false };
  let out = (rate * BigInt(10000 + adjustBp)) / 10000n;
  out = ((out + 500n) / 1000n) * 1000n;
  if (adjustBp < 0 && floor && out < floor) out = floor > rate ? rate : floor;
  return { rate: out, applied: out !== rate };
}

const pct = (n: number, d: number) => (d > 0 ? Math.floor((n * 100) / d) : 0);

export async function yieldNightly<T extends { night: IsoDate; rate: bigint }>(tx: Tx, rt: { id: string; propertyId: string; minRate: bigint | null }, rows: T[]): Promise<(T & { yieldBp: number; yieldRuleId: string | null })[]> {
  const plain = rows.map((r) => ({ ...r, yieldBp: 0, yieldRuleId: null as string | null }));
  if (!rows.length) return plain;
  const rules = await tx.yieldRule.findMany({ where: { propertyId: rt.propertyId, isActive: true, OR: [{ roomTypeId: null }, { roomTypeId: rt.id }] } });
  if (!rules.length) return plain;
  const first = toDbDate(rows[0].night);
  const last = toDbDate(rows[rows.length - 1].night);
  const [locks, prop, totalRooms, typeRooms, sold] = await Promise.all([
    tx.rateLock.findMany({ where: { propertyId: rt.propertyId, OR: [{ roomTypeId: null }, { roomTypeId: rt.id }], fromDate: { lte: last }, toDate: { gte: first } } }),
    tx.property.findUniqueOrThrow({ where: { id: rt.propertyId }, select: { businessDate: true } }),
    tx.room.count({ where: { ...SELLABLE_ROOM, propertyId: rt.propertyId } }),
    tx.room.count({ where: { ...SELLABLE_ROOM, propertyId: rt.propertyId, roomTypeId: rt.id } }),
    tx.roomNight.findMany({ where: { propertyId: rt.propertyId, kind: RoomNightKind.OCCUPIED, night: { gte: first, lte: last }, ...SOLD_NIGHT }, select: { night: true, room: { select: { roomTypeId: true } } } }),
  ]);
  const bd = fromDbDate(prop.businessDate);
  return plain.map((r) => {
    if (locks.some((l) => fromDbDate(l.fromDate) <= r.night && fromDbDate(l.toDate) >= r.night)) return r;
    const nightSold = sold.filter((s) => fromDbDate(s.night) === r.night);
    const occ = { property: pct(nightSold.length, totalRooms), type: pct(nightSold.filter((s) => s.room.roomTypeId === rt.id).length, typeRooms) };
    const daysAhead = Math.round((Date.parse(r.night) - Date.parse(bd)) / 86_400_000);
    const rule = pickRule(rules, occ, daysAhead);
    if (!rule) return r;
    const y = applyYield(r.rate, rule.adjustBp, rt.minRate);
    return y.applied ? { ...r, rate: y.rate, yieldBp: rule.adjustBp, yieldRuleId: rule.id } : r;
  });
}
