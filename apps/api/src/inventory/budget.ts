import { Prisma } from '@lc/db';
import { budgetPeriod, budgetVerdict, fromDbDate, toDbDate, type BudgetPeriodKind, type BudgetPosition, type BudgetVerdict } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 113: ngân sách mua hàng theo bộ phận.
 * - Đã ghi sổ trong kỳ: phiếu nhập mua đã ghi (giá chưa VAT) + hoá đơn mua không qua kho, không gắn đơn mua.
 * - Đã cam kết: phần chưa nhận của đơn mua còn mở + yêu cầu mua đã duyệt chưa lên đơn, lập đến hết kỳ (cam kết của kỳ trước
 *   chưa nhận hàng chuyển sang kỳ này, vì khi nhận hàng sẽ ghi sổ vào kỳ nhận).
 * Bộ phận của đơn mua = bộ phận của yêu cầu gốc, không có yêu cầu thì theo bộ phận của kho nhận.
 * Ngày theo giờ Việt Nam.
 */
const VN_DATE = (col: Prisma.Sql) => Prisma.sql`((${col} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

export async function lockBudgetTx(tx: Tx, propertyId: string, department: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`budget:${propertyId}:${department}`}))`;
}

async function spendTx(tx: Tx, propertyId: string, department: string, start: string, end: string, excludeRequestId?: string | null) {
  const s = toDbDate(start);
  const e = toDbDate(end);
  const [receipts] = await tx.$queryRaw<{ v: bigint }[]>`
    SELECT coalesce(sum(d.net), 0)::bigint AS v FROM stock_docs d
    JOIN warehouses w ON w.id = d.warehouse_id
    LEFT JOIN purchase_orders po ON po.id = d.purchase_order_id
    LEFT JOIN purchase_requests pr ON pr.id = po.request_id
    WHERE d.property_id = ${propertyId} AND d.type = 'RECEIPT' AND d.status = 'POSTED' AND d.doc_date >= ${s} AND d.doc_date < ${e}
      AND coalesce(pr.department, d.usali_dept, w.usali_dept) = ${department}`;
  const [invoices] = await tx.$queryRaw<{ v: bigint }[]>`
    SELECT coalesce(sum(i.net), 0)::bigint AS v FROM purchase_invoices i
    WHERE i.property_id = ${propertyId} AND i.status = 'POSTED' AND i.stock_doc_id IS NULL AND i.purchase_order_id IS NULL
      AND i.posting_date >= ${s} AND i.posting_date < ${e} AND i.usali_dept = ${department}`;
  const [orders] = await tx.$queryRaw<{ v: bigint }[]>`
    SELECT coalesce(round(sum((l.qty - l.received_qty) * l.unit_price)), 0)::bigint AS v FROM purchase_orders po
    JOIN purchase_order_lines l ON l.order_id = po.id
    JOIN warehouses w ON w.id = po.warehouse_id
    LEFT JOIN purchase_requests pr ON pr.id = po.request_id
    WHERE po.property_id = ${propertyId} AND po.status IN ('OPEN', 'PARTIAL') AND l.qty > l.received_qty
      AND ${VN_DATE(Prisma.sql`po.created_at`)} < ${e}
      AND coalesce(pr.department, w.usali_dept) = ${department}`;
  const [requests] = await tx.$queryRaw<{ v: bigint }[]>`
    SELECT coalesce(sum(r.est_total), 0)::bigint AS v FROM purchase_requests r
    WHERE r.property_id = ${propertyId} AND r.status = 'APPROVED' AND r.department = ${department}
      AND ${VN_DATE(Prisma.sql`r.created_at`)} < ${e}
      AND r.id <> ${excludeRequestId ?? '00000000-0000-0000-0000-000000000000'}::uuid`;
  return { actual: receipts.v + invoices.v, committed: orders.v + requests.v, receipts: receipts.v, invoices: invoices.v, openOrders: orders.v, approvedRequests: requests.v };
}

/** Mọi ngân sách (tháng, quý) bao ngày `on` của bộ phận, kèm đã ghi sổ và đã cam kết */
export async function budgetPositionsTx(tx: Tx, propertyId: string, department: string, on: string, excludeRequestId?: string | null) {
  const month = budgetPeriod(on, 'MONTH');
  const quarter = budgetPeriod(on, 'QUARTER');
  const envs = await tx.budgetEnvelope.findMany({
    where: { propertyId, department, OR: [{ periodKind: 'MONTH', periodStart: toDbDate(month.start) }, { periodKind: 'QUARTER', periodStart: toDbDate(quarter.start) }] },
  });
  const out: (BudgetPosition & { periodEnd: string; detail: Awaited<ReturnType<typeof spendTx>> })[] = [];
  for (const env of envs) {
    const kind = env.periodKind as BudgetPeriodKind;
    const p = kind === 'MONTH' ? month : quarter;
    const detail = await spendTx(tx, propertyId, department, p.start, p.end, excludeRequestId);
    out.push({ envelopeId: env.id, periodKind: kind, periodStart: fromDbDate(env.periodStart), periodEnd: p.end, amount: env.amount, actual: detail.actual, committed: detail.committed, detail });
  }
  return out;
}

export async function budgetCheckTx(tx: Tx, propertyId: string, department: string, on: string, needed: bigint, excludeRequestId?: string | null) {
  const positions = await budgetPositionsTx(tx, propertyId, department, on, excludeRequestId);
  return budgetVerdict(needed, positions);
}

/** Ảnh chụp lần kiểm (lưu JSON, tiền dạng chuỗi) */
export function budgetSnapshot(v: BudgetVerdict, at: string) {
  return {
    at,
    configured: v.configured,
    ok: v.ok,
    needed: v.needed.toString(),
    positions: v.positions.map((p) => ({ periodKind: p.periodKind, periodStart: p.periodStart, amount: p.amount.toString(), actual: p.actual.toString(), committed: p.committed.toString(), available: p.available.toString(), over: p.over })),
  };
}

/** Giá ước tính của yêu cầu mua: giá dự kiến của dòng, không có thì giá nhập gần nhất của mặt hàng tại cơ sở */
export async function estimateRequestTx(tx: Tx, propertyId: string, lines: { itemId: string; qty: Prisma.Decimal; estPrice: bigint | null }[]) {
  const missing = lines.filter((l) => l.estPrice === null).map((l) => l.itemId);
  const last = new Map<string, bigint>();
  if (missing.length) {
    const rows = await tx.$queryRaw<{ item_id: string; unit_cost: bigint }[]>`
      SELECT DISTINCT ON (l.item_id) l.item_id::text, l.unit_cost FROM stock_doc_lines l JOIN stock_docs d ON d.id = l.doc_id
      WHERE d.property_id = ${propertyId} AND d.type = 'RECEIPT' AND d.status = 'POSTED' AND l.item_id = ANY(${missing}::uuid[])
      ORDER BY l.item_id, d.doc_date DESC, d.created_at DESC`;
    for (const r of rows) last.set(r.item_id, r.unit_cost);
  }
  let total = 0n;
  let unpriced = 0;
  for (const l of lines) {
    const price = l.estPrice ?? last.get(l.itemId) ?? null;
    if (price === null) {
      unpriced++;
      continue;
    }
    total += BigInt(l.qty.mul(price.toString()).toFixed(0, Prisma.Decimal.ROUND_HALF_UP));
  }
  return { total, unpriced };
}
