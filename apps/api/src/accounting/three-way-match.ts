import { Prisma, PurchaseMatchStatus, StockDocStatus } from '@lc/db';
import type { Tx } from '../prisma/prisma.service';

const D = Prisma.Decimal;

/**
 * Phase 49: đối chiếu 3 chiều đơn mua (PO) – phiếu nhập kho (GRN) – hoá đơn nhà cung cấp.
 * Ngưỡng cho phép đọc từ môi trường; lệch quá ngưỡng thì hoá đơn ở trạng thái VARIANCE và không được thanh toán
 * cho đến khi quản lý ký duyệt chênh lệch (POST purchase-invoices/:id/approve-variance, ghi nhật ký nhạy cảm).
 */
export function matchTolerance() {
  const n = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(+v) && +v >= 0 ? Math.floor(+v) : d);
  return {
    /** lệch đơn giá so với PO, phần vạn (200 = 2%) */
    priceBp: n(process.env.PO_MATCH_PRICE_TOL_BP, 200),
    /** lệch số lượng hoá đơn so với số đã nhận, phần vạn */
    qtyBp: n(process.env.PO_MATCH_QTY_TOL_BP, 0),
    /** lệch tiền hàng (trước thuế) tuyệt đối, VND */
    amountVnd: BigInt(n(process.env.PO_MATCH_AMOUNT_TOL_VND, 10_000)),
  };
}

export type MatchLine = { item: string; poQty: string; grnQty: string; invQty: string; poPrice: string; invPrice: string; priceVarBp: number; qtyVarBp: number; flags: string[] };
export type MatchResult = { status: PurchaseMatchStatus; lines: MatchLine[]; expectedNet: string; invoiceNet: string; amountVar: string; reasons: string[]; tolerance: { priceBp: number; qtyBp: number; amountVnd: string } };

const bp = (diff: Prisma.Decimal, base: Prisma.Decimal) => (base.isZero() ? (diff.isZero() ? 0 : 10_000) : Number(diff.abs().mul(10_000).div(base.abs()).toFixed(0, D.ROUND_HALF_UP)));

/**
 * So từng dòng: đơn giá hoá đơn với đơn giá PO; số lượng hoá đơn với số lượng đã nhận kho (GRN) và không vượt số đặt;
 * tổng tiền hàng hoá đơn với giá trị nhận kho tính theo giá PO. Hàm thuần, dùng chung cho kiểm thử.
 */
export function evaluateMatch(
  input: { lines: { item: string; poQty: Prisma.Decimal; grnQty: Prisma.Decimal; invQty: Prisma.Decimal; poPrice: bigint; invPrice: bigint }[]; invoiceNet: bigint },
  tol = matchTolerance(),
): MatchResult {
  const reasons: string[] = [];
  let expected = new D(0);
  const lines = input.lines.map((l) => {
    const flags: string[] = [];
    const priceVarBp = bp(new D(l.invPrice.toString()).sub(l.poPrice.toString()), new D(l.poPrice.toString()));
    const qtyVarBp = bp(l.invQty.sub(l.grnQty), l.grnQty);
    if (priceVarBp > tol.priceBp) flags.push('PRICE');
    if (qtyVarBp > tol.qtyBp) flags.push('QTY');
    if (l.grnQty.isZero()) flags.push('NO_GRN');
    if (l.grnQty.gt(l.poQty)) flags.push('OVER_PO');
    expected = expected.add(l.grnQty.mul(l.poPrice.toString()));
    if (flags.includes('PRICE')) reasons.push(`${l.item}: đơn giá ${l.invPrice} lệch ${(priceVarBp / 100).toFixed(2)}% so với PO ${l.poPrice}`);
    if (flags.includes('QTY')) reasons.push(`${l.item}: số lượng hoá đơn ${l.invQty} khác số đã nhận ${l.grnQty}`);
    if (flags.includes('NO_GRN')) reasons.push(`${l.item}: chưa có phiếu nhập kho`);
    if (flags.includes('OVER_PO')) reasons.push(`${l.item}: nhận ${l.grnQty} vượt số đặt ${l.poQty}`);
    return { item: l.item, poQty: l.poQty.toString(), grnQty: l.grnQty.toString(), invQty: l.invQty.toString(), poPrice: l.poPrice.toString(), invPrice: l.invPrice.toString(), priceVarBp, qtyVarBp, flags };
  });
  const expectedNet = BigInt(expected.toFixed(0, D.ROUND_HALF_UP));
  const amountVar = input.invoiceNet - expectedNet;
  if ((amountVar < 0n ? -amountVar : amountVar) > tol.amountVnd) reasons.push(`Tiền hàng hoá đơn ${input.invoiceNet} lệch ${amountVar} so với giá trị nhận kho theo giá PO ${expectedNet}`);
  if (!lines.length) reasons.push('Đơn mua chưa có dòng nào được nhận kho');
  return {
    status: reasons.length ? PurchaseMatchStatus.VARIANCE : PurchaseMatchStatus.MATCHED,
    lines,
    expectedNet: expectedNet.toString(),
    invoiceNet: input.invoiceNet.toString(),
    amountVar: amountVar.toString(),
    reasons,
    tolerance: { priceBp: tol.priceBp, qtyBp: tol.qtyBp, amountVnd: tol.amountVnd.toString() },
  };
}

/** Hoá đơn ghi cùng phiếu nhập theo đơn mua: số lượng hoá đơn = số lượng phiếu, đơn giá hoá đơn = đơn giá nhập. */
export async function matchReceiptInvoiceTx(tx: Tx, stockDocId: string, invoiceNet: bigint): Promise<MatchResult | null> {
  const doc = await tx.stockDoc.findUnique({ where: { id: stockDocId }, select: { purchaseOrderId: true, lines: { select: { qty: true, unitCost: true, poLineId: true, item: { select: { code: true, name: true } } } } } });
  if (!doc?.purchaseOrderId) return null;
  const poLines = new Map((await tx.purchaseOrderLine.findMany({ where: { orderId: doc.purchaseOrderId } })).map((l) => [l.id, l]));
  const lines = doc.lines
    .filter((l) => l.poLineId && poLines.has(l.poLineId))
    .map((l) => {
      const p = poLines.get(l.poLineId as string)!;
      return { item: `${l.item.code} ${l.item.name}`, poQty: p.qty, grnQty: l.qty, invQty: l.qty, poPrice: p.unitPrice, invPrice: l.unitCost };
    });
  return evaluateMatch({ lines, invoiceNet });
}

/**
 * Hoá đơn nhập tay có gắn đơn mua: so tổng tiền hàng với giá trị đã nhận kho (các phiếu nhập còn hiệu lực của đơn,
 * chưa có hoá đơn riêng) tính theo giá PO. Không có dòng chi tiết trên hoá đơn nhập tay nên số lượng hoá đơn = số đã nhận.
 */
export async function matchManualInvoiceTx(tx: Tx, purchaseOrderId: string, invoiceNet: bigint): Promise<MatchResult> {
  const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: purchaseOrderId }, include: { lines: true } });
  const items = new Map((await tx.stockItem.findMany({ where: { id: { in: po.lines.map((l) => l.itemId) } }, select: { id: true, code: true, name: true } })).map((i) => [i.id, `${i.code} ${i.name}`]));
  const invoiced = new Set((await tx.purchaseInvoice.findMany({ where: { stockDocId: { not: null }, status: 'POSTED' }, select: { stockDocId: true } })).map((i) => i.stockDocId));
  const docs = await tx.stockDoc.findMany({ where: { purchaseOrderId, status: StockDocStatus.POSTED }, select: { id: true, lines: { select: { poLineId: true, qty: true } } } });
  const grn = new Map<string, Prisma.Decimal>();
  for (const d of docs) if (!invoiced.has(d.id)) for (const l of d.lines) if (l.poLineId) grn.set(l.poLineId, (grn.get(l.poLineId) ?? new D(0)).add(l.qty));
  const lines = po.lines.map((l) => {
    const g = grn.get(l.id) ?? new D(0);
    return { item: items.get(l.itemId) ?? l.itemId, poQty: l.qty, grnQty: g, invQty: g, poPrice: l.unitPrice, invPrice: l.unitPrice };
  });
  // Dòng chưa nhận gì không phải lỗi của hoá đơn nhận một phần; chỉ báo khi cả đơn chưa nhận
  const received = lines.filter((l) => l.grnQty.gt(0));
  return evaluateMatch({ lines: received, invoiceNet });
}

/** Sẵn sàng thanh toán: hoá đơn còn hiệu lực và không có chênh lệch chưa được duyệt. */
export const readyForPayment = (i: { status: string; matchStatus: PurchaseMatchStatus }) => i.status === 'POSTED' && i.matchStatus !== PurchaseMatchStatus.VARIANCE;
