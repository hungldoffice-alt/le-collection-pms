import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { GiftVoucherStatus, Payment } from '@lc/db';
import { fromDbDate, voucherRedeemError, type IsoDate } from '@lc/shared';
import { Tx } from '../prisma/prisma.service';

export const COMPANY_ENTITY = 'COMPANY';
/** Pháp nhân của cơ sở: pháp nhân riêng (đang hoạt động) hoặc công ty mặc định */
export async function entityOfTx(tx: Tx, propertyId: string) {
  const p = await tx.property.findUnique({ where: { id: propertyId }, select: { organization: { select: { id: true, isActive: true } } } });
  return p?.organization?.isActive ? p.organization.id : COMPANY_ENTITY;
}

/**
 * Kiểm tra trước khi ghi khoản thanh toán GIFT_VOUCHER (đã khoá phiếu FOR UPDATE).
 * Thu: phiếu còn hiệu lực, còn đủ số dư, cùng pháp nhân với cơ sở bán, cơ sở nằm trong danh sách áp dụng; phiếu gói dịch vụ
 * dùng một lần đúng mệnh giá (Phase 150). Huỷ thu (reversalOfId): hoàn lại đúng phiếu đã trừ.
 */
export async function checkVoucherTx(tx: Tx, a: { amount: bigint; voucherCode?: string; reversalOfId?: string; businessDate: Date; propertyId: string }) {
  if (a.reversalOfId) {
    const orig = await tx.giftVoucherRedemption.findUnique({ where: { paymentId: a.reversalOfId } });
    if (!orig) throw new ConflictException('Khoản thu gốc không gắn phiếu quà tặng');
    await tx.$queryRaw`SELECT id FROM gift_vouchers WHERE id = ${orig.voucherId}::uuid FOR UPDATE`;
    const v = await tx.giftVoucher.findUniqueOrThrow({ where: { id: orig.voucherId }, select: { status: true, code: true } });
    if (v.status === GiftVoucherStatus.EXPIRED) throw new ConflictException({ statusCode: 409, code: 'VOUCHER_EXPIRED', message: `Phiếu ${v.code} đã hết hạn và ghi nhận thu nhập: khôi phục phiếu trước khi huỷ khoản thu` });
    return orig.voucherId;
  }
  if (a.amount <= 0n) throw new BadRequestException('Hoàn tiền phiếu quà tặng: huỷ đúng khoản thu bằng phiếu');
  const code = a.voucherCode?.trim().toUpperCase();
  if (!code) throw new BadRequestException('Nhập mã phiếu quà tặng');
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM gift_vouchers WHERE code = ${code} FOR UPDATE`;
  if (!rows.length) throw new NotFoundException(`Không có phiếu quà tặng ${code}`);
  const v = await tx.giftVoucher.findUniqueOrThrow({ where: { id: rows[0].id } });
  const [sellingEntity, propertyEntity] = await Promise.all([entityOfTx(tx, v.propertyId), entityOfTx(tx, a.propertyId)]);
  const err = voucherRedeemError(
    { kind: v.kind, status: v.status, balance: v.balance, faceValue: v.faceValue, expiresOn: fromDbDate(v.expiresOn) as IsoDate, sellingEntity, participatingPropertyIds: v.participatingPropertyIds },
    { amount: a.amount, propertyId: a.propertyId, propertyEntity, businessDate: fromDbDate(a.businessDate) as IsoDate },
  );
  if (err) throw new ConflictException({ statusCode: 409, code: err.code, message: `Phiếu ${code}: ${err.message}` });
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
