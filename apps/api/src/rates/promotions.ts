import { BadRequestException } from '@nestjs/common';
import { applyPromotions, fromDbDate, promoStackingError, type IsoDate, type PromoRule } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

export type ResolvedPromo = PromoRule & { id: string; name: string; redemptionRule?: string };

/**
 * Tìm và kiểm tra mã khuyến mãi cho một kỳ ở (Phase 33): mã phải đang dùng, đúng cơ sở, mọi đêm nằm trong khoảng áp dụng,
 * đủ số đêm tối thiểu, và bộ mã dùng chung được (mã không cộng dồn chỉ dùng một mình).
 * 20/12/2026: mã còn trong hạn dùng (valid_from..valid_to) và áp được ở cơ sở khác nếu có trong applicable_property_ids.
 */
export async function resolvePromotions(tx: Tx, propertyId: string, codes: string[] | undefined, nights: IsoDate[], at?: Date): Promise<ResolvedPromo[]> {
  const want = (codes ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean);
  if (!want.length) return [];
  const dupe = promoStackingError(want.map((code) => ({ code, stackable: true })));
  if (dupe) throw new BadRequestException(dupe);
  // 20/12/2026: mã của chính cơ sở trước, rồi mã cơ sở khác cho phép áp ở đây (applicable_property_ids)
  const rows = await tx.ratePromotion.findMany({ where: { code: { in: want }, OR: [{ propertyId }, { applicablePropertyIds: { has: propertyId } }] } });
  const now = at ?? new Date();
  const out: ResolvedPromo[] = [];
  for (const code of want) {
    const same = rows.filter((r) => r.code === code);
    const p = same.find((r) => r.propertyId === propertyId) ?? same.find((r) => r.isActive) ?? same[0];
    if (!p || !p.isActive) throw new BadRequestException(`Mã khuyến mãi ${code} không có hoặc đã ngừng`);
    if ((p.validFrom && now < p.validFrom) || (p.validTo && now > p.validTo)) throw new BadRequestException(`Mã ${code} chưa đến hạn hoặc đã hết hạn dùng`);
    const from = p.stayFrom ? fromDbDate(p.stayFrom) : null;
    const to = p.stayTo ? fromDbDate(p.stayTo) : null;
    if (nights.some((n) => (from && n < from) || (to && n > to))) throw new BadRequestException(`Mã ${code} chỉ áp cho đêm ở ${from ?? '…'} đến ${to ?? '…'}`);
    if (nights.length < p.minNights) throw new BadRequestException(`Mã ${code} cần ở tối thiểu ${p.minNights} đêm`);
    out.push({ id: p.id, code: p.code, name: p.name, kind: p.kind, valueBp: p.valueBp, amount: p.amount, stackable: p.stackable, priority: p.priority, redemptionRule: p.redemptionRule });
  }
  const err = promoStackingError(out);
  if (err) throw new BadRequestException(err);
  return out;
}

/** Áp khuyến mãi lên giá từng đêm, giữ giá sàn của hạng phòng */
export function promoNightly(nights: { night: IsoDate; rate: bigint }[], promos: ResolvedPromo[], floor: bigint | null) {
  return nights.map((n) => {
    const r = applyPromotions(n.rate, promos, floor);
    return { night: n.night, baseRate: n.rate, rate: r.rate, discount: r.discount, floorApplied: r.floorApplied, applied: r.applied };
  });
}
