import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role, type PaymentAccount } from '@lc/db';
import { BANK_BINS, BANK_MEMO_PREFIX, MEMO_PREFIX_RE } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, Tx, isUniqueViolation } from '../prisma/prisma.service';

export interface PaymentAccountInput {
  bankCode: string;
  accountNo: string;
  accountName: string;
  memoPrefix?: string;
  propertyId?: string | null;
  isDefault?: boolean;
}

/** Tên ngân hàng SePay / Casso gửi trong webhook → mã ngân hàng (dùng khi số tài khoản không khớp tài khoản nào) */
const GATEWAY_BANK: Record<string, string> = {
  VIETCOMBANK: 'VCB', VCB: 'VCB', BIDV: 'BIDV', MBBANK: 'MB', MB: 'MB', TECHCOMBANK: 'TCB', TCB: 'TCB', ACB: 'ACB', VPBANK: 'VPB', VPB: 'VPB',
};
export const bankFromGateway = (g: unknown) => (typeof g === 'string' ? GATEWAY_BANK[g.toUpperCase().replace(/[^A-Z]/g, '')] ?? null : null);

/**
 * 20/12/2026: tài khoản nhận VietQR theo ngân hàng (VCB, BIDV…). Chỉ quản trị toàn chuỗi được thêm / tắt, vì đây là nơi tiền về.
 * Mỗi tài khoản có tiền tố nội dung chuyển khoản riêng (LCVCB, LCBIDV) in trước mã thanh toán.
 */
@Injectable()
export class PaymentAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private chainAdmin(u: AuthUser) {
    if (!u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null)) throw new ForbiddenException('Chỉ quản trị toàn chuỗi được khai báo tài khoản nhận tiền');
  }

  list() {
    return this.prisma.paymentAccount.findMany({ orderBy: [{ isActive: 'desc' }, { propertyId: 'asc' }, { bankCode: 'asc' }] });
  }

  async create(d: PaymentAccountInput, u: AuthUser) {
    this.chainAdmin(u);
    const bankCode = d.bankCode.toUpperCase();
    const bankBin = (BANK_BINS as Record<string, string>)[bankCode];
    if (!bankBin) throw new BadRequestException(`Chưa hỗ trợ ngân hàng ${bankCode} (đang hỗ trợ: ${Object.keys(BANK_BINS).join(', ')})`);
    const memoPrefix = (d.memoPrefix ?? (BANK_MEMO_PREFIX as Record<string, string>)[bankCode] ?? `LC${bankCode}`).toUpperCase();
    if (!MEMO_PREFIX_RE.test(memoPrefix)) throw new BadRequestException('Tiền tố nội dung chuyển khoản phải là LC + 2-6 chữ in hoa (vd LCVCB)');
    if (d.propertyId && !(await this.prisma.property.findUnique({ where: { id: d.propertyId }, select: { id: true } }))) throw new NotFoundException(`Không có cơ sở ${d.propertyId}`);
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (d.isDefault) await this.clearDefaultTx(tx, d.propertyId ?? null);
        const a = await tx.paymentAccount.create({ data: { bankCode, bankBin, accountNo: d.accountNo, accountName: d.accountName.trim().toUpperCase(), memoPrefix, propertyId: d.propertyId ?? null, isDefault: d.isDefault ?? false, createdBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId ?? undefined, action: 'payment_account.create', entity: 'payment_account', entityId: a.id, after: a, sensitive: true });
        return a;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Tài khoản hoặc tiền tố nội dung chuyển khoản đã có');
      throw e;
    }
  }

  async update(id: string, d: { isActive?: boolean; isDefault?: boolean; accountName?: string }, u: AuthUser) {
    this.chainAdmin(u);
    const before = await this.prisma.paymentAccount.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có tài khoản');
    return this.prisma.$transaction(async (tx) => {
      if (d.isDefault) await this.clearDefaultTx(tx, before.propertyId);
      const a = await tx.paymentAccount.update({ where: { id }, data: { ...(d.isActive !== undefined ? { isActive: d.isActive } : {}), ...(d.isDefault !== undefined ? { isDefault: d.isDefault } : {}), ...(d.accountName ? { accountName: d.accountName.trim().toUpperCase() } : {}) } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId ?? undefined, action: 'payment_account.update', entity: 'payment_account', entityId: id, before, after: a, sensitive: true });
      return a;
    });
  }

  private clearDefaultTx(tx: Tx, propertyId: string | null) {
    return tx.paymentAccount.updateMany({ where: { propertyId, isDefault: true }, data: { isDefault: false } });
  }
}

/**
 * Chọn tài khoản nhận tiền cho một cơ sở: tài khoản của chính cơ sở trước, rồi tài khoản chung của chuỗi
 * (chỉ cho cơ sở không gắn pháp nhân riêng: tiền của pháp nhân khác không được về tài khoản công ty).
 * Có bankCode thì phải đúng ngân hàng đó; không có thì lấy tài khoản mặc định. Trả null = dùng cấu hình cũ (VIETQR_* / pháp nhân).
 */
export async function pickPaymentAccountTx(tx: Tx, propertyId: string, hasOwnLegalEntity: boolean, bankCode?: string): Promise<PaymentAccount | null> {
  const scopes = hasOwnLegalEntity ? [{ propertyId }] : [{ propertyId }, { propertyId: null }];
  const rows = await tx.paymentAccount.findMany({ where: { isActive: true, OR: scopes, ...(bankCode ? { bankCode: bankCode.toUpperCase() } : {}) } });
  const rank = (a: PaymentAccount) => (a.propertyId === propertyId ? 0 : 2) + (a.isDefault ? 0 : 1);
  const sorted = rows.sort((a, b) => rank(a) - rank(b));
  if (bankCode) {
    if (!sorted.length) throw new BadRequestException(`Chưa khai báo tài khoản ${bankCode.toUpperCase()} nhận tiền cho cơ sở này`);
    return sorted[0];
  }
  return sorted.find((a) => a.isDefault) ?? sorted[0] ?? null;
}
