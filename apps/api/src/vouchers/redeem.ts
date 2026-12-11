import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { GiftVoucherStatus, Payment } from '@lc/db';
import { fromDbDate } from '@lc/shared';
import { Tx } from '../prisma/prisma.service';

/**
 * Kiểm tra trước khi ghi khoản thanh toán GIFT_VOUCHER (đã khoá phiếu FOR UPDATE).
 * Thu: phiếu còn hiệu lực, còn đủ số dư. Huỷ thu (reversalOfId): hoàn lại đúng phiếu đã trừ.
 */
export async function checkVoucherTx(tx: Tx, a: { amount: bigint; voucherCode?: string; reversalOfId?: string; businessDate: Date }) {
  if (a.reversalOfId) {
    const orig = await tx.giftVoucherRedemption.findUnique({ where: { paymentId: a.reversalOfId } });
    if (!orig) throw new ConflictException('Khoản thu gốc không gắn phiếu quà tặng');
    await tx.$queryRaw`SELECT id FROM gift_vouchers WHERE id = ${orig.voucherId}::uuid FOR UPDATE`;
    return orig.voucherId;
  }
  if (a.amount <= 0n) throw new BadRequestException('Hoàn tiền phiếu quà tặng: huỷ đúng khoản thu bằng phiếu');
  const code = a.voucherCode?.trim().toUpperCase();
  if (!code) throw new BadRequestException('Nhập mã phiếu quà tặng');
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM gift_vouchers WHERE code = ${code} FOR UPDATE`;
  if (!rows.length) throw new NotFoundException(`Không có phiếu quà tặng ${code}`);
  const v = await tx.giftVoucher.findUniqueOrThrow({ where: { id: rows[0].id } });
  if (v.status === GiftVoucherStatus.VOID) throw new ConflictException(`Phiếu ${code} đã huỷ`);
  if (v.status === GiftVoucherStatus.USED || v.balance === 0n) throw new ConflictException(`Phiếu ${code} đã dùng hết`);
  if (v.expiresOn < a.businessDate) throw new ConflictException(`Phiếu ${code} hết hạn ngày ${fromDbDate(v.expiresOn).split('-').reverse().join('/')}`);
  if (a.amount > v.balance) throw new ConflictException(`Phiếu ${code} chỉ còn ${v.balance.toLocaleString('vi-VN')} VND`);
  return v.id;
}

/** Sau khi ghi khoản thanh toán: ghi lượt dùng phiếu, cập nhật số dư và trạng thái. */
export async function applyVoucherTx(tx: Tx, voucherId: string, p: Payment, actor?: string) {
  const v = await tx.giftVoucher.findUniqueOrThrow({ where: { id: voucherId } });
  const balance = v.balance - p.amount; // khoản âm (huỷ thu) cộng lại số dư
  if (balance < 0n || balance > v.faceValue) throw new ConflictException('Số dư phiếu quà tặng không hợp lệ');
  await tx.giftVoucherRedemption.create({ data: { voucherId, paymentId: p.id, propertyId: p.propertyId, amount: p.amount, createdBy: actor } });
  const status = v.status === GiftVoucherStatus.VOID ? v.status : balance === 0n ? GiftVoucherStatus.USED : GiftVoucherStatus.ACTIVE;
  await tx.giftVoucher.update({ where: { id: voucherId }, data: { balance, status } });
}
