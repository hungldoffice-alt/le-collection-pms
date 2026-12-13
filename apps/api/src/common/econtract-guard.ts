import { toDbDate, type IsoDate } from '@lc/shared';
import type { PrismaService, Tx } from '../prisma/prisma.service';

/**
 * Phase 155: kiểm soát hợp đồng điện tử dùng chung cho kinh doanh (hợp đồng giá) và công nợ (hạn mức),
 * để hai mô-đun không import lẫn nhau.
 */
export const vnToday = (now = new Date()): IsoDate => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
/** Bật mặc định; 'off' = tắt kiểm soát (hợp đồng giá mới có hiệu lực ngay, tăng hạn mức không cần hợp đồng ký số) */
export const econtractGuardOn = () => (process.env.ECONTRACT_GUARD ?? 'on').toLowerCase() !== 'off';

/** Hạn mức lớn nhất của các hợp đồng tín dụng điện tử đã ký đủ, đang hiệu lực của đối tác (null nếu không có) */
export async function signedCreditMax(tx: Tx | PrismaService, agentId: string, today = vnToday()) {
  const rows = await tx.eContract.findMany({ where: { agentId, kind: 'CORPORATE_CREDIT', state: 'FULLY_SIGNED', effectiveFrom: { lte: toDbDate(today) }, effectiveTo: { gte: toDbDate(today) } }, select: { creditLimit: true } });
  let max: bigint | null = null;
  for (const r of rows) if (r.creditLimit !== null && (max === null || r.creditLimit > max)) max = r.creditLimit;
  return max;
}

/** Hợp đồng giá có hợp đồng điện tử đã ký đủ, còn hạn làm căn cứ không */
export async function salesContractSigned(tx: Tx | PrismaService, salesContractId: string, today = vnToday()) {
  return !!(await tx.eContract.findFirst({ where: { salesContractId, state: 'FULLY_SIGNED', effectiveTo: { gte: toDbDate(today) } }, select: { id: true } }));
}
