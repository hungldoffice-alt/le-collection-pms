import { Prisma } from '@lc/db';
import { SELLABLE_ROOM } from '../common/sellable';
import type { Tx } from '../prisma/prisma.service';

const monthEnd = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo, 0));
};

export type BrandFeeRow = { propertyId: string; month: string; keys: number; roomRevenue: bigint; netRevenue: bigint; royalty: bigint; marketing: bigint; tech: bigint; mgmt: bigint; total: bigint; rule: Record<string, unknown> };

/**
 * Phase 78: tính phí thương hiệu / tiếp thị chung / công nghệ / quản lý của tháng từ sổ cái (đã qua Night Audit):
 * doanh thu phòng thuần = TK 511 bộ phận ROOMS trừ giảm trừ 521 ROOMS; tổng doanh thu thuần = 511 − 521 của cơ sở.
 * Số phòng (key) = phòng mở bán đang dùng. Chỉ các cơ sở có quy tắc đang bật, hiệu lực từ trước cuối tháng.
 */
export async function computeBrandFees(tx: Tx, month: string, propertyId?: string): Promise<BrandFeeRow[]> {
  const end = monthEnd(month);
  const start = new Date(`${month}-01T00:00:00Z`);
  const rules = await tx.brandFeeRule.findMany({ where: { isActive: true, effectiveFrom: { lte: end }, ...(propertyId ? { propertyId } : {}) }, orderBy: { propertyId: 'asc' } });
  if (!rules.length) return [];
  const pids = rules.map((r) => r.propertyId);
  const rev = await tx.$queryRaw<{ property_id: string; room: bigint | null; net: bigint | null }[]>`
    SELECT l.property_id,
           sum(CASE WHEN l.usali_dept = 'ROOMS' THEN l.credit - l.debit ELSE 0 END)::bigint AS room,
           sum(l.credit - l.debit)::bigint AS net
      FROM gl_lines l JOIN gl_entries e ON e.id = l.entry_id
     WHERE l.posting_date BETWEEN ${start}::date AND ${end}::date AND l.property_id = ANY(${pids})
       AND (l.account_code LIKE '511%' OR l.account_code LIKE '521%')
       AND e.source IS DISTINCT FROM 'CLOSING' AND e.source IS DISTINCT FROM 'INTERCOMPANY'
       AND NOT EXISTS (SELECT 1 FROM gl_entries o WHERE o.id = e.reversal_of_id AND o.source = 'INTERCOMPANY') -- Phase 109: chứng từ đảo của chứng từ nội bộ cũng là nội bộ
     GROUP BY l.property_id`;
  const keys = await tx.room.groupBy({ by: ['propertyId'], where: { ...SELLABLE_ROOM, propertyId: { in: pids } }, _count: { _all: true } });
  const pos = (v: bigint) => (v > 0n ? v : 0n);
  return rules.map((r) => {
    const x = rev.find((y) => y.property_id === r.propertyId);
    const roomRevenue = pos(x?.room ?? 0n);
    const netRevenue = pos(x?.net ?? 0n);
    const k = keys.find((y) => y.propertyId === r.propertyId)?._count._all ?? 0;
    const royalty = (roomRevenue * BigInt(r.royaltyBp)) / 10000n;
    const marketing = (roomRevenue * BigInt(r.marketingBp)) / 10000n + BigInt(k) * r.marketingPerKey;
    const tech = BigInt(k) * r.techPerKey;
    const mgmt = (netRevenue * BigInt(r.mgmtBp)) / 10000n;
    return {
      propertyId: r.propertyId, month, keys: k, roomRevenue, netRevenue, royalty, marketing, tech, mgmt, total: royalty + marketing + tech + mgmt,
      rule: { royaltyBp: r.royaltyBp, marketingBp: r.marketingBp, marketingPerKey: r.marketingPerKey.toString(), techPerKey: r.techPerKey.toString(), mgmtBp: r.mgmtBp, effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10) },
    };
  });
}

/** Lập bảng kê khi khoá sổ (cùng transaction). Đã có bảng kê của tháng thì bỏ qua cơ sở đó. */
export async function generateBrandFeeStatementsTx(tx: Tx, month: string, actor: string) {
  const rows = await computeBrandFees(tx, month);
  const have = new Set((await tx.brandFeeStatement.findMany({ where: { month }, select: { propertyId: true } })).map((s) => s.propertyId));
  const fresh = rows.filter((r) => !have.has(r.propertyId));
  if (fresh.length) await tx.brandFeeStatement.createMany({ data: fresh.map((r) => ({ ...r, rule: r.rule as Prisma.InputJsonValue, createdBy: actor })) });
  return fresh.length;
}
