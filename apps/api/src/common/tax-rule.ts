import { toDbDate, type Components } from '@lc/shared';
import type { ChargeTaxRule, FolioLine } from '@lc/db';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 111: quy tắc thuế đang áp cho (cơ sở, bộ phận) ở một ngày kinh doanh: quy tắc riêng của cơ sở trước, rồi mặc định chuỗi;
 * lấy quy tắc có ngày hiệu lực gần nhất không sau ngày đó, chưa ngừng dùng. Không có quy tắc = cách tính mặc định.
 */
export async function resolveTaxRuleTx(tx: Tx, propertyId: string, department: string, businessDate: Date | string): Promise<ChargeTaxRule | null> {
  const on = typeof businessDate === 'string' ? toDbDate(businessDate) : businessDate;
  const rules = await tx.chargeTaxRule.findMany({
    where: { department, retiredAt: null, effectiveFrom: { lte: on }, OR: [{ propertyId }, { propertyId: null }] },
    orderBy: { effectiveFrom: 'desc' },
  });
  return rules.find((r) => r.propertyId === propertyId) ?? rules.find((r) => r.propertyId === null) ?? null;
}

/** Phần còn lại của dòng gốc (trừ các dòng giảm trừ / chuyển đã ghi) để chia theo tỷ lệ */
export async function remainingOfTx(tx: Tx, line: Pick<FolioLine, 'id' | 'net' | 'serviceCharge' | 'excise' | 'levy' | 'vat'>): Promise<Components> {
  const back = await tx.folioLine.aggregate({ where: { reversalOfId: line.id }, _sum: { net: true, serviceCharge: true, excise: true, levy: true, vat: true } });
  return {
    net: line.net + (back._sum.net ?? 0n),
    serviceCharge: line.serviceCharge + (back._sum.serviceCharge ?? 0n),
    excise: line.excise + (back._sum.excise ?? 0n),
    levy: line.levy + (back._sum.levy ?? 0n),
    vat: line.vat + (back._sum.vat ?? 0n),
  };
}
