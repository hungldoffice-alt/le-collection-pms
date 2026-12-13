import { GiftVoucherStatus } from '@lc/db';
import { fromDbDate, toDbDate, VOUCHER_BREAKAGE_ACCOUNT_DEFAULT, type IsoDate } from '@lc/shared';
import type { AuditService } from '../common/audit.service';
import type { LedgerService } from '../accounting/ledger.service';
import type { Tx } from '../prisma/prisma.service';

export const breakageAccount = () => (/^\d{3,10}$/.test(process.env.VOUCHER_BREAKAGE_ACCOUNT ?? '') ? process.env.VOUCHER_BREAKAGE_ACCOUNT! : VOUCHER_BREAKAGE_ACCOUNT_DEFAULT);
const vnd = (n: bigint) => n.toLocaleString('vi-VN');

/**
 * Phase 150, chạy trong Night Audit của một cơ sở (cùng giao dịch, sau bút toán tổng hợp):
 * 1. Phiếu bán ở cơ sở khác được dùng tại cơ sở này trong ngày: chuyển 3387 về cơ sở bán (Nợ 3387 cơ sở bán / Có 3387 cơ sở dùng),
 *    huỷ thu thì chuyển ngược. Doanh thu đã ghi ở cơ sở phục vụ qua folio; tổng công ty không đổi.
 * 2. Phiếu bán ở cơ sở này hết hạn trong hoặc trước ngày kinh doanh còn số dư: ghi nhận vào thu nhập
 *    (Nợ 3387 / Có VOUCHER_BREAKAGE_ACCOUNT, mặc định 711), phiếu chuyển "Hết hạn", số dư về 0.
 */
export async function voucherNightTx(ledger: LedgerService, audit: AuditService, tx: Tx, a: { propertyId: string; businessDate: IsoDate; nightAuditId: string; actor?: string }) {
  let transferred = 0;
  const reds = await tx.giftVoucherRedemption.findMany({
    where: { propertyId: a.propertyId, transferEntryId: null, payment: { nightAuditId: a.nightAuditId }, voucher: { propertyId: { not: a.propertyId } } },
    include: { voucher: { select: { code: true, propertyId: true } } },
    orderBy: { createdAt: 'asc' },
  });
  for (const r of reds) {
    if (r.amount === 0n) continue;
    const amt = r.amount > 0n ? r.amount : -r.amount;
    const d = `${r.amount > 0n ? 'Dùng' : 'Huỷ dùng'} phiếu quà tặng ${r.voucher.code} tại ${a.propertyId} (bán ở ${r.voucher.propertyId}): chuyển doanh thu chưa thực hiện`;
    const lines = r.amount > 0n
      ? [{ account: '3387', debit: amt, description: d, propertyId: r.voucher.propertyId }, { account: '3387', credit: amt, description: d, propertyId: a.propertyId }]
      : [{ account: '3387', debit: amt, description: d, propertyId: a.propertyId }, { account: '3387', credit: amt, description: d, propertyId: r.voucher.propertyId }];
    const gl = await ledger.postTx(tx, { voucherType: 'TH', postingDate: a.businessDate, propertyId: a.propertyId, description: d.slice(0, 250), source: 'VOUCHER_XFER', sourceRef: `GVX:${r.id}`, actor: a.actor ?? 'night-audit', lines });
    await tx.giftVoucherRedemption.update({ where: { id: r.id }, data: { transferEntryId: gl.id } });
    transferred++;
  }

  let expired = 0;
  let breakage = 0n;
  const acct = breakageAccount();
  const due = await tx.giftVoucher.findMany({ where: { propertyId: a.propertyId, status: GiftVoucherStatus.ACTIVE, balance: { gt: 0n }, expiresOn: { lte: toDbDate(a.businessDate) } }, orderBy: { code: 'asc' } });
  for (const v0 of due) {
    await tx.$queryRaw`SELECT id FROM gift_vouchers WHERE id = ${v0.id}::uuid FOR UPDATE`;
    const v = await tx.giftVoucher.findUniqueOrThrow({ where: { id: v0.id } });
    if (v.status !== GiftVoucherStatus.ACTIVE || v.balance <= 0n) continue;
    const exp = fromDbDate(v.expiresOn);
    const d = `Phiếu quà tặng ${v.code} hết hạn ${exp.slice(8, 10)}/${exp.slice(5, 7)}/${exp.slice(0, 4)}, còn ${vnd(v.balance)} ₫ chưa dùng: ghi nhận thu nhập`;
    const gl = await ledger.postTx(tx, {
      voucherType: 'TH', postingDate: a.businessDate, propertyId: a.propertyId, description: d.slice(0, 250), source: 'VOUCHER_BREAKAGE', sourceRef: `VBRK:${v.id}:${exp}`, actor: a.actor ?? 'night-audit',
      lines: [{ account: '3387', debit: v.balance, description: d.slice(0, 250) }, { account: acct, credit: v.balance, description: d.slice(0, 250) }],
    });
    await tx.giftVoucher.update({ where: { id: v.id }, data: { status: GiftVoucherStatus.EXPIRED, breakageAmount: v.balance, balance: 0n, breakageAt: toDbDate(a.businessDate), breakageEntryId: gl.id } });
    await audit.log(tx, { actor: a.actor ?? 'night-audit', propertyId: a.propertyId, action: 'voucher.breakage', entity: 'gift_voucher', entityId: v.id, before: { status: v.status, balance: v.balance }, after: { status: 'EXPIRED', breakage: v.balance, account: acct, glEntryId: gl.id, voucherNo: gl.voucherNo } });
    expired++;
    breakage += v.balance;
  }
  return { transferred, expired, breakage };
}
