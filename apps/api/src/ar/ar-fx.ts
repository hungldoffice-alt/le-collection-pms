import { ConflictException } from '@nestjs/common';
import { Prisma } from '@lc/db';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 141: tỷ giá kế toán nhập cho một ngày (bảng exchange_rates, Phase 34), hoặc ngày gần nhất trong 7 ngày trước.
 * Trả chuỗi tỷ giá (tối đa 4 số lẻ) hoặc null.
 */
export async function fxRateOnTx(tx: Tx, currency: string, date: IsoDate): Promise<{ rate: string; date: IsoDate } | null> {
  const fx = await tx.exchangeRate.findFirst({ where: { currency, date: { lte: toDbDate(date), gte: toDbDate(addDays(date, -7)) } }, orderBy: { date: 'desc' } });
  return fx ? { rate: decStr(fx.rate, 4), date: fromDbDate(fx.date) } : null;
}

export async function requireFxRateTx(tx: Tx, currency: string, date: IsoDate) {
  const r = await fxRateOnTx(tx, currency, date);
  if (!r) throw new ConflictException({ code: 'FX_RATE_MISSING', message: `Chưa có tỷ giá ${currency} cho ngày ${date.split('-').reverse().join('/')} (hoặc 7 ngày trước đó): nhập tỷ giá ở Giá, tỷ giá hoặc ghi tỷ giá ngân hàng trên chứng từ` });
  return r.rate;
}

/** Decimal → chuỗi bỏ số 0 thừa sau dấu chấm, tối đa dp chữ số lẻ */
export function decStr(d: Prisma.Decimal | string | number, dp: number): string {
  const s = new Prisma.Decimal(d).toFixed(dp);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** Tổng số ngoại tệ (chuỗi) của các dòng cấn trừ còn hiệu lực, dạng Decimal */
export function sumForeign(rows: { foreignAmount: Prisma.Decimal | null }[]) {
  return rows.reduce((a, r) => a.plus(r.foreignAmount ?? 0), new Prisma.Decimal(0));
}
