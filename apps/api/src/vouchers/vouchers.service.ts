import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioLineType, FolioStatus, GiftVoucherStatus, PaymentMethod, Prisma } from '@lc/db';
import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { randomInt } from 'crypto';
import { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService } from '../prisma/prisma.service';
import { SellVoucherDto } from './dto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // bỏ I, O, 0, 1 cho dễ đọc
const newCode = () => 'GV-' + Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const MIN_FACE = 10_000n;
const MAX_FACE = 1_000_000_000n;

/**
 * Phiếu quà tặng (Smile POS gift voucher). Bán: folio vãng lai ghi dòng GIFT_VOUCHER (Có 3387, không VAT, không phí phục vụ),
 * thu đủ mệnh giá, đóng folio. Dùng: thanh toán GIFT_VOUCHER ở bất kỳ folio nào trong chuỗi (Nợ 3387), xem FolioService.payTx.
 */
@Injectable()
export class VouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly audit: AuditService,
  ) {}

  async list(propertyId: string, q?: string, status?: string) {
    const term = q?.trim();
    const rows = await this.prisma.giftVoucher.findMany({
      where: {
        propertyId,
        ...(status && status in GiftVoucherStatus ? { status: status as GiftVoucherStatus } : {}),
        ...(term ? { OR: [{ code: { contains: term.toUpperCase() } }, { buyerName: { contains: term, mode: Prisma.QueryMode.insensitive } }, { recipient: { contains: term, mode: Prisma.QueryMode.insensitive } }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const all = await this.prisma.giftVoucher.groupBy({ by: ['status'], where: { propertyId }, _sum: { balance: true, faceValue: true }, _count: { _all: true } });
    const active = all.find((a) => a.status === GiftVoucherStatus.ACTIVE);
    return {
      vouchers: rows,
      summary: { sold: all.filter((a) => a.status !== GiftVoucherStatus.VOID).reduce((n, a) => n + a._count._all, 0), outstanding: active?._sum.balance ?? 0n, activeCount: active?._count._all ?? 0 },
    };
  }

  /** Tra cứu theo mã: dùng được ở mọi cơ sở trong chuỗi */
  async lookup(code: string) {
    const v = await this.prisma.giftVoucher.findUnique({
      where: { code: code.trim().toUpperCase() },
      include: { redemptions: { orderBy: { createdAt: 'asc' }, include: { payment: { select: { folio: { select: { label: true } }, businessDate: true } } } } },
    });
    if (!v) throw new NotFoundException('Không có phiếu quà tặng này');
    return {
      ...v,
      redemptions: v.redemptions.map(({ payment, ...r }) => ({ ...r, businessDate: fromDbDate(payment.businessDate), folio: payment.folio.label })),
    };
  }

  async sell(propertyId: string, dto: SellVoucherDto, u: AuthUser) {
    const face = BigInt(dto.faceValue);
    if (face < MIN_FACE || face > MAX_FACE) throw new BadRequestException('Mệnh giá từ 10.000 đến 1.000.000.000 VND');
    const paid = dto.payments.reduce((a, p) => a + BigInt(p.amount), 0n);
    if (paid !== face) throw new BadRequestException(`Thu đủ đúng mệnh giá: đang ${paid.toLocaleString('vi-VN')} / ${face.toLocaleString('vi-VN')} VND`);
    return this.prisma.$transaction(async (tx) => {
      const property = await lockPropertyShared(tx, propertyId);
      const bd = fromDbDate(property.businessDate);
      const expires = dto.expiresOn ?? addDays(bd, 365);
      if (expires <= bd) throw new BadRequestException('Hạn dùng phải sau ngày kinh doanh hiện tại');
      let code = newCode();
      while (await tx.giftVoucher.findUnique({ where: { code } })) code = newCode();
      const folio = await tx.folio.create({ data: { propertyId, label: `Phiếu quà tặng ${code}` } });
      await this.folio.chargeTx(tx, { folioId: folio.id, property, department: 'GIFT_VOUCHER', gross: face, description: `Bán phiếu quà tặng ${code}${dto.recipient ? ` tặng ${dto.recipient}` : ''}`, sourceKey: `GV:${code}`, actor: u.username });
      for (const p of dto.payments) {
        if (BigInt(p.amount) > 0n) await this.folio.payTx(tx, { folioId: folio.id, method: p.method as PaymentMethod, amount: BigInt(p.amount), reference: p.reference, actor: u.username });
      }
      await tx.folio.update({ where: { id: folio.id }, data: { status: FolioStatus.CLOSED, closedAt: new Date() } });
      const v = await tx.giftVoucher.create({
        data: { code, propertyId, faceValue: face, balance: face, expiresOn: toDbDate(expires), buyerName: dto.buyerName?.trim() || null, recipient: dto.recipient?.trim() || null, note: dto.note?.trim() || null, saleFolioId: folio.id, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'voucher.sell', entity: 'gift_voucher', entityId: v.id, after: { code, faceValue: face, expiresOn: expires, methods: dto.payments.map((p) => p.method) } });
      return v;
    });
  }

  /**
   * Huỷ phiếu chưa dùng lần nào (bán nhầm, khách trả lại): giảm trừ dòng bán, ghi huỷ các khoản thu của folio bán.
   * Phiếu đã dùng một phần thì không huỷ; số dư còn lại xử lý theo chính sách hết hạn.
   */
  async void(propertyId: string, id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM gift_vouchers WHERE id = ${id}::uuid FOR UPDATE`;
      const v = await tx.giftVoucher.findUnique({ where: { id } });
      if (!v || v.propertyId !== propertyId) throw new NotFoundException('Không có phiếu quà tặng');
      if (v.status === GiftVoucherStatus.VOID) throw new ConflictException('Phiếu đã huỷ');
      if (v.balance !== v.faceValue || (await tx.giftVoucherRedemption.count({ where: { voucherId: id } }))) throw new ConflictException('Phiếu đã được dùng, không huỷ được');
      if (!v.saleFolioId) throw new ConflictException('Phiếu không có folio bán');
      await lockPropertyShared(tx, propertyId);
      await tx.folio.update({ where: { id: v.saleFolioId }, data: { status: FolioStatus.OPEN, closedAt: null } });
      const note = `Huỷ phiếu ${v.code}: ${reason}`;
      const lines = await tx.folioLine.findMany({ where: { folioId: v.saleFolioId, type: FolioLineType.CHARGE } });
      for (const l of lines) {
        const back = await tx.folioLine.aggregate({ where: { reversalOfId: l.id }, _sum: { gross: true } });
        if (l.gross + (back._sum.gross ?? 0n) > 0n) await this.folio.rebateTx(tx, l.id, note, undefined, u.username);
      }
      const pays = await tx.payment.findMany({ where: { folioId: v.saleFolioId, reversalOfId: null } });
      let refunded = 0n;
      for (const p of pays) {
        const done = await tx.payment.aggregate({ where: { reversalOfId: p.id }, _sum: { amount: true } });
        const left = p.amount + (done._sum.amount ?? 0n);
        if (left === 0n) continue;
        await this.folio.payTx(tx, { folioId: v.saleFolioId, method: p.method, amount: -left, reference: `Hoàn tiền: ${note}`, reversalOfId: p.id, actor: u.username });
        refunded += left;
      }
      await tx.folio.update({ where: { id: v.saleFolioId }, data: { status: FolioStatus.CLOSED, closedAt: new Date() } });
      const done = await tx.giftVoucher.update({ where: { id }, data: { status: GiftVoucherStatus.VOID, balance: 0n, voidedAt: new Date(), voidedBy: u.username, voidReason: reason } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'voucher.void', entity: 'gift_voucher', entityId: id, before: { status: v.status, balance: v.balance }, after: { reason, refunded }, sensitive: true });
      return { ...done, refunded: String(refunded) };
    });
  }
}
