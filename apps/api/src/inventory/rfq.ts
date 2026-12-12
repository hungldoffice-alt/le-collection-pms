import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@lc/db';
import { rfqVerdict } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

/** Phase 115: ngưỡng phải có báo giá (chưa VAT), số báo giá tối thiểu, cửa sổ chống chia nhỏ đơn */
export const rfqConfig = () => ({
  threshold: BigInt(Math.trunc(num(process.env.RFQ_THRESHOLD_VND, 20_000_000))),
  minQuotes: Math.max(1, Math.trunc(num(process.env.RFQ_MIN_QUOTES, 3))),
  splitWindowDays: Math.trunc(num(process.env.RFQ_SPLIT_WINDOW_DAYS, 7)),
});

/** Tổng các đơn chưa huỷ cùng nhà cung cấp, cùng cơ sở trong cửa sổ mà chưa qua báo giá / ngoại lệ (dấu hiệu chia nhỏ đơn) */
async function windowTotalTx(tx: Tx, propertyId: string, supplierId: string, days: number) {
  if (days <= 0) return 0n;
  const [r] = await tx.$queryRaw<{ v: bigint }[]>`
    SELECT coalesce(round(sum(l.qty * l.unit_price)), 0)::bigint AS v FROM purchase_orders po JOIN purchase_order_lines l ON l.order_id = po.id
    WHERE po.property_id = ${propertyId} AND po.supplier_id = ${supplierId}::uuid AND po.status <> 'CANCELLED'
      AND po.rfq_quote_count IS NULL AND po.sole_source_exception_id IS NULL
      AND po.created_at >= now() - make_interval(days => ${days}::int)`;
  return r.v;
}

export interface RfqOutcome {
  quoteCount: number | null;
  soleSourceExceptionId: string | null;
  justification: string | null;
  cheapest: boolean | null;
}

/**
 * Đơn từ ngưỡng (cộng đơn cùng nhà cung cấp trong cửa sổ) phải có đủ báo giá trong yêu cầu mua gốc, hoặc ngoại lệ một nguồn đã duyệt
 * (cùng cơ sở, cùng nhà cung cấp, trần không nhỏ hơn đơn, chưa dùng). Không chọn báo giá rẻ nhất thì phải ghi lý do.
 */
export async function rfqCheckTx(tx: Tx, input: { propertyId: string; supplierId: string; requestId: string | null; orderTotal: bigint; today: string; soleSourceExceptionId?: string | null; justification?: string | null }): Promise<RfqOutcome> {
  const cfg = rfqConfig();
  const none: RfqOutcome = { quoteCount: null, soleSourceExceptionId: null, justification: null, cheapest: null };
  if (input.soleSourceExceptionId) {
    const ex = await tx.soleSourceException.findUnique({ where: { id: input.soleSourceExceptionId } });
    if (!ex || ex.propertyId !== input.propertyId || ex.supplierId !== input.supplierId) throw new BadRequestException('Ngoại lệ một nguồn không thuộc cơ sở / nhà cung cấp của đơn');
    if (ex.requestId && ex.requestId !== input.requestId) throw new BadRequestException('Ngoại lệ một nguồn gắn với yêu cầu mua khác');
    if (ex.status !== 'APPROVED') throw new ConflictException({ statusCode: 409, code: 'SOLE_SOURCE_NOT_APPROVED', message: ex.status === 'USED' ? 'Ngoại lệ một nguồn đã dùng cho đơn khác' : 'Ngoại lệ một nguồn chưa được quản trị hệ thống duyệt' });
    if (input.orderTotal > ex.maxAmount) throw new ConflictException({ statusCode: 409, code: 'SOLE_SOURCE_LIMIT', message: `Giá trị đơn vượt trần của ngoại lệ (${ex.maxAmount.toString()} đồng)` });
    const n = await tx.soleSourceException.updateMany({ where: { id: ex.id, status: 'APPROVED' }, data: { status: 'USED' } });
    if (n.count !== 1) throw new ConflictException('Ngoại lệ một nguồn vừa được dùng cho đơn khác');
    return { ...none, soleSourceExceptionId: ex.id };
  }
  const windowTotal = await windowTotalTx(tx, input.propertyId, input.supplierId, cfg.splitWindowDays);
  const quotes = input.requestId
    ? (await tx.purchaseQuote.findMany({ where: { requestId: input.requestId, withdrawnAt: null, supplier: { isActive: true } }, select: { supplierId: true, total: true, validUntil: true } })).map((q) => ({ supplierId: q.supplierId, total: q.total, validUntil: q.validUntil ? q.validUntil.toISOString().slice(0, 10) : null }))
    : [];
  const v = rfqVerdict({ orderTotal: input.orderTotal, windowTotal, threshold: cfg.threshold, minQuotes: cfg.minQuotes, supplierId: input.supplierId, quotes, today: input.today });
  if (!v.required) return none;
  if (!v.ok) throw new ConflictException({ statusCode: 409, code: v.code, message: v.message, quoteCount: v.quoteCount, threshold: cfg.threshold.toString(), windowTotal: windowTotal.toString() });
  const justification = input.justification?.trim() || null;
  if (!v.cheapest && (!justification || justification.length < 10)) {
    throw new ConflictException({ statusCode: 409, code: 'RFQ_JUSTIFICATION_REQUIRED', message: `Không chọn báo giá thấp nhất (${v.lowestTotal.toString()} đồng): ghi lý do chọn nhà cung cấp này (ít nhất 10 ký tự)` });
  }
  return { quoteCount: v.quoteCount, soleSourceExceptionId: null, justification, cheapest: v.cheapest };
}

export const orderTotalOf = (lines: { qty: string; unitPrice: string }[]) =>
  lines.reduce((a, l) => a + BigInt(new Prisma.Decimal(l.qty).mul(l.unitPrice).toFixed(0, Prisma.Decimal.ROUND_HALF_UP)), 0n);
