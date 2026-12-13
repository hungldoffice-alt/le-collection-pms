import { ForbiddenException } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import type { IsoDate } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import type { PrismaService } from '../prisma/prisma.service';

export type Db = PrismaService | Prisma.TransactionClient;
export const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const MONEY = /^\d{1,15}$/;
export const QTY = /^\d{1,13}(\.\d{1,4})?$/;
export const KG = /^\d{1,9}(\.\d{1,3})?$/;

/** Vai trò xem trang Hàng ra đảo */
export const FREIGHT_VIEW = [Role.ACCOUNTANT, Role.MANAGER, Role.STOREKEEPER];
/** Tài khoản */
export const GIT = '151';
export const CLAIM_AR = '1388';
export const DEPOSIT = '244';
export const OTHER_EXPENSE = '811';
export const AP = '331';
export const CASH = '1111';
export const BANK = '1121';
export const VAT_IN = '1331';

const num = (name: string, def: number, min: number, max: number) => {
  const v = Math.floor(Number(process.env[name] ?? def));
  return Number.isFinite(v) && v >= min && v <= max ? v : def;
};
/** Số ngày đi đường mặc định từ đất liền ra đảo khi lô không khai giờ đến (dùng chung với điểm đặt hàng) */
export const transitLeadDays = () => num('ISLAND_TRANSIT_LEAD_DAYS', 3, 0, 60);
/** Quá giờ đến dự kiến bao nhiêu giờ thì báo lô hàng trễ */
export const delayGraceHours = () => num('FREIGHT_DELAY_GRACE_HOURS', 12, 0, 168);
/** Chu kỳ quét lô trễ, vỏ bao bì chưa trả (ms, 0 = tắt) */
export const scanIntervalMs = () => num('FREIGHT_SCAN_INTERVAL_MS', 30 * 60_000, 0, 86_400_000);
/** Vỏ bao bì giữ quá bao nhiêu ngày thì nhắc gửi trả */
export const packagingReturnDays = () => num('PACKAGING_RETURN_DAYS', 60, 7, 365);
/** Gửi trả vỏ quá bao nhiêu ngày mà nhà cung cấp chưa hoàn ký quỹ thì nhắc */
export const packagingCreditDays = () => num('PACKAGING_CREDIT_DAYS', 30, 7, 180);

export function need(u: AuthUser, code: string, propertyId: string) {
  if (!hasPerm(u, code, propertyId)) throw new ForbiddenException(`Cần quyền ${code}`);
}

/** Số chứng từ liên tục theo tiền tố và tháng: LH2612-0001 (lô hàng), GBN2612-0001 (giấy báo nợ), TV2612-0001 (trả vỏ) */
export async function nextNo(tx: Prisma.TransactionClient, prefix: 'LH' | 'GBN' | 'TV', date: IsoDate) {
  const ym = date.slice(2, 4) + date.slice(5, 7);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'freight:' + prefix + ':' + ym}))`;
  const like = `${prefix}${ym}-`;
  const n =
    prefix === 'LH'
      ? await tx.freightShipment.count({ where: { code: { startsWith: like } } })
      : prefix === 'GBN'
        ? await tx.freightClaim.count({ where: { claimNo: { startsWith: like } } })
        : await tx.packagingReturn.count({ where: { returnNo: { startsWith: like } } });
  return `${like}${String(n + 1).padStart(4, '0')}`;
}

export const big = (v: bigint | null | undefined) => (v ?? 0n).toString();
