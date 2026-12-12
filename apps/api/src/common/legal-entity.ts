import { BANK_BINS } from '@lc/shared';
import type { PrismaService, Tx } from '../prisma/prisma.service';

/**
 * Phase 56: pháp nhân của một cơ sở. Cơ sở chưa gắn pháp nhân riêng (mặc định, quyết định "Chung một công ty")
 * dùng company_profile và tài khoản VietQR trong biến môi trường; cơ sở gắn organizations dùng MST, địa chỉ, tài khoản của pháp nhân đó.
 */
export interface LegalEntity {
  organizationId: string | null;
  name: string;
  taxCode: string;
  address: string;
  phone: string | null;
  email: string | null;
  logoPath: string | null;
  einvoiceReady: boolean;
  bank: { bankBin: string; accountNo: string; accountName: string };
}

const envBank = () => ({ bankBin: process.env.VIETQR_BANK_BIN ?? BANK_BINS.MB, accountNo: process.env.VIETQR_ACCOUNT_NO ?? '', accountName: process.env.VIETQR_ACCOUNT_NAME ?? '' });

export async function legalEntityFor(db: PrismaService | Tx, propertyId: string | null | undefined): Promise<LegalEntity> {
  const p = propertyId ? await db.property.findUnique({ where: { id: propertyId }, select: { organization: true } }) : null;
  const o = p?.organization;
  if (o && o.isActive) {
    return {
      organizationId: o.id, name: o.name, taxCode: o.taxCode, address: o.address, phone: o.phone, email: o.email, logoPath: o.logoPath, einvoiceReady: o.einvoiceReady,
      bank: o.bankAccountNo && o.bankBin ? { bankBin: o.bankBin, accountNo: o.bankAccountNo, accountName: o.bankAccountName ?? o.name } : { bankBin: '', accountNo: '', accountName: '' },
    };
  }
  const c = await db.companyProfile.findUnique({ where: { id: 'company' }, select: { name: true, taxCode: true, address: true, phone: true, email: true } });
  return { organizationId: null, name: c?.name ?? 'Le Collection', taxCode: c?.taxCode ?? '', address: c?.address ?? '', phone: c?.phone ?? null, email: c?.email ?? null, logoPath: null, einvoiceReady: !!c, bank: envBank() };
}
