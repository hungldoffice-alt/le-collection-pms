import { GiftVoucherStatus } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { TableData } from '../common/xlsx';
import type { PrismaService } from '../prisma/prisma.service';

type Out = Omit<TableData, 'title'>;
const vnd = (v: bigint) => Number(v).toLocaleString('vi-VN') + ' ₫';

/**
 * Phase 38: Nợ phiếu quà tặng chưa dùng (doanh thu chưa thực hiện, TK 3387) tại một ngày.
 * Số dư từng phiếu tính lại từ lượt dùng có ngày kinh doanh ≤ ngày chọn (không đọc cột balance), để xem lại được ngày cũ.
 * Đối chiếu với số dư Có TK 3387 trên sổ cái (chỉ có sau Night Audit; 3387 có thể gồm khoản khác nên chỉ để tham khảo).
 * Phiếu hết hạn còn số dư được liệt kê riêng; ghi nhận thu nhập từ phiếu hết hạn là quyết định của kế toán, hệ thống không tự ghi.
 */
export async function voucherLiability(db: PrismaService, pid: string | null, asOf: IsoDate): Promise<Out> {
  const day = toDbDate(asOf);
  const end = new Date(Date.parse(asOf) + 864e5 - 7 * 3600_000); // hết ngày asOf theo giờ VN
  const vs = await db.giftVoucher.findMany({
    where: { ...(pid ? { propertyId: pid } : {}), createdAt: { lt: end }, OR: [{ voidedAt: null }, { voidedAt: { gte: end } }] },
    include: { redemptions: { select: { amount: true, payment: { select: { businessDate: true } } } }, },
    orderBy: [{ expiresOn: 'asc' }, { code: 'asc' }],
  });
  const rows: Record<string, unknown>[] = [];
  let outstanding = 0n;
  let expired = 0n;
  for (const v of vs) {
    const used = v.redemptions.filter((r) => r.payment.businessDate <= day).reduce((a, r) => a + r.amount, 0n);
    const balance = v.faceValue - used;
    if (balance <= 0n) continue;
    // Phase 150: phiếu hết hạn đã ghi nhận vào thu nhập (Nợ 3387) từ ngày Night Audit đó: không còn là nợ phiếu
    if (v.status === GiftVoucherStatus.EXPIRED && v.breakageAt && v.breakageAt <= day) continue;
    const isExpired = v.expiresOn < day;
    if (isExpired) expired += balance;
    outstanding += balance;
    rows.push({
      code: v.code, property: v.propertyId, sold: new Date(v.createdAt.getTime() + 7 * 3600_000).toISOString().slice(0, 10), expiresOn: fromDbDate(v.expiresOn),
      face: v.faceValue, used, balance, state: isExpired ? 'Hết hạn, còn số dư' : v.status === GiftVoucherStatus.VOID ? 'Huỷ sau ngày chọn' : 'Còn hạn',
    });
  }
  const gl = await db.glLine.aggregate({ where: { accountCode: '3387', postingDate: { lte: day }, ...(pid ? { propertyId: pid } : {}) }, _sum: { debit: true, credit: true } });
  const glBalance = (gl._sum.credit ?? 0n) - (gl._sum.debit ?? 0n);
  return {
    columns: [
      { key: 'code', label: 'Mã phiếu' }, { key: 'property', label: 'Cơ sở bán' }, { key: 'sold', label: 'Ngày bán', type: 'date' }, { key: 'expiresOn', label: 'Hạn dùng', type: 'date' },
      { key: 'face', label: 'Mệnh giá', type: 'money' }, { key: 'used', label: 'Đã dùng', type: 'money' }, { key: 'balance', label: 'Còn nợ khách', type: 'money' }, { key: 'state', label: 'Tình trạng' },
    ],
    rows,
    totals: { code: `${rows.length} phiếu`, face: rows.reduce((a, r) => a + (r.face as bigint), 0n), used: rows.reduce((a, r) => a + (r.used as bigint), 0n), balance: outstanding },
    subtitle: `Còn nợ ${vnd(outstanding)} (hết hạn còn dư ${vnd(expired)}) · Sổ cái TK 3387: ${vnd(glBalance)} · Chênh lệch ${vnd(outstanding - glBalance)}`,
  };
}
