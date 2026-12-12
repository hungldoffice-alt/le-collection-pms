import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@lc/db';
import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

export interface SourceFxInput {
  sourceCurrency?: string | null;
  sourceAmount?: string;
  sourceExchangeRate?: string;
}

/**
 * Phase 34: tiền tệ gốc của đặt phòng (OTA báo giá USD…). Lưu số tiền gốc, tỷ giá áp dụng và số VND quy đổi
 * (số nguyên). Tỷ giá bỏ trống = tỷ giá kế toán nhập cho ngày kinh doanh (hoặc gần nhất trong 7 ngày trước).
 * Trả undefined khi không đổi, null-hoá cả bộ khi sourceCurrency = null / 'VND'.
 */
export async function resolveSourceFx(tx: Tx, businessDate: Date, f: SourceFxInput) {
  if (f.sourceCurrency === undefined) {
    if (f.sourceAmount !== undefined || f.sourceExchangeRate !== undefined) throw new BadRequestException('Chọn tiền tệ gốc trước khi nhập số tiền, tỷ giá');
    return undefined;
  }
  if (f.sourceCurrency === null || f.sourceCurrency === 'VND') return { sourceCurrency: null, sourceAmount: null, sourceExchangeRate: null, sourceVndAmount: null };
  if (!f.sourceAmount) throw new BadRequestException('Nhập số tiền theo tiền tệ gốc');
  const amount = new Prisma.Decimal(f.sourceAmount);
  if (!amount.isPositive()) throw new BadRequestException('Số tiền gốc phải lớn hơn 0');
  let rate: Prisma.Decimal;
  if (f.sourceExchangeRate) rate = new Prisma.Decimal(f.sourceExchangeRate);
  else {
    const fx = await tx.exchangeRate.findFirst({ where: { currency: f.sourceCurrency, date: { lte: businessDate, gte: toDbDate(addDays(fromDbDate(businessDate), -7)) } }, orderBy: { date: 'desc' } });
    if (!fx) throw new ConflictException(`Chưa có tỷ giá ${f.sourceCurrency} cho ngày ${fromDbDate(businessDate)}: nhập tỷ giá OTA hoặc nhờ kế toán nhập tỷ giá ngày`);
    rate = fx.rate;
  }
  if (!rate.isPositive()) throw new BadRequestException('Tỷ giá phải lớn hơn 0');
  return {
    sourceCurrency: f.sourceCurrency,
    sourceAmount: amount,
    sourceExchangeRate: rate,
    sourceVndAmount: BigInt(amount.mul(rate).toFixed(0, Prisma.Decimal.ROUND_HALF_UP)),
  };
}
