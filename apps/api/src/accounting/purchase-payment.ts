import { CapexMilestoneStatus, Prisma, PurchaseInvoiceStatus, PurchaseMatchStatus } from '@lc/db';
import { deductibilityOnCreate, fromDbDate, NONCASH_THRESHOLD_VND, type IsoDate } from '@lc/shared';
import type { AuditService } from '../common/audit.service';
import type { Tx } from '../prisma/prisma.service';
import type { LedgerService } from './ledger.service';
import { readyForPayment } from './three-way-match';

/** Phase 96: ngưỡng hoá đơn mua vào phải thanh toán không dùng tiền mặt (VND, gồm thuế). Đổi bằng TAX_NONCASH_THRESHOLD_VND. */
export const noncashThreshold = () => (process.env.TAX_NONCASH_THRESHOLD_VND ? BigInt(process.env.TAX_NONCASH_THRESHOLD_VND) : NONCASH_THRESHOLD_VND);
export const SRC_NONCASH_VAT = 'NONCASH_VAT';
/** Chứng từ trả nhà cung cấp lập ở Kế toán, thẻ Công nợ */
export const SRC_SETTLEMENT = 'SETTLEMENT';
/** Chứng từ ghi sổ của hoá đơn đầu vào nhập tay ở Kế toán, thẻ Mua vào */
export const SRC_PURCHASE = 'PURCHASE';
/** Chứng từ lập tay ở Sổ nhật ký */
export const SRC_MANUAL = 'MANUAL';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Tiền giữ lại bảo hành còn giữ của từng hoá đơn nhà thầu: mốc công trình đã nghiệm thu, chưa nhả giữ lại.
 * Phần này chưa trả được nên một lần trả hoá đơn chỉ gồm tổng hoá đơn trừ đi phần giữ lại.
 */
export async function retentionHeldTx(tx: Tx, invoiceIds: string[]): Promise<Map<string, bigint>> {
  const out = new Map<string, bigint>();
  if (!invoiceIds.length) return out;
  const rows = await tx.capexMilestone.findMany({
    where: { purchaseInvoiceId: { in: invoiceIds }, status: CapexMilestoneStatus.CERTIFIED, retentionReleasedAt: null, retentionAmount: { gt: 0n } },
    select: { purchaseInvoiceId: true, retentionAmount: true },
  });
  for (const r of rows) out.set(r.purchaseInvoiceId!, (out.get(r.purchaseInvoiceId!) ?? 0n) + r.retentionAmount);
  return out;
}

/**
 * Hoá đơn còn hiệu lực nhưng chứng từ ghi sổ của nó đã bị đảo ở Sổ nhật ký (trước đây đảo được, hoặc chứng từ tàu chạy của lô hàng
 * ghép): sổ cái không còn công nợ của hoá đơn đó nên không trả. Trả về hoá đơn → số chứng từ đảo.
 */
export async function reversedInvoiceVouchersTx(tx: Tx, invoices: { id: string; glEntryId: string | null }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const entryIds = invoices.flatMap((i) => (i.glEntryId ? [i.glEntryId] : []));
  if (!entryIds.length) return out;
  const revs = await tx.glEntry.findMany({ where: { reversalOfId: { in: entryIds } }, select: { reversalOfId: true, voucherNo: true } });
  const by = new Map(revs.map((r) => [r.reversalOfId!, r.voucherNo]));
  for (const i of invoices) if (i.glEntryId && by.has(i.glEntryId)) out.set(i.id, by.get(i.glEntryId)!);
  return out;
}

/** Số dư phải trả nhà cung cấp trên sổ cái: Có trừ Nợ của TK 331 theo đối tượng, toàn công ty. Âm là đang trả trước. */
export async function supplierLedgerBalanceTx(tx: Tx, supplierId: string): Promise<bigint> {
  const [r] = await tx.$queryRaw<{ bal: bigint | null }[]>`
    SELECT SUM(l.credit - l.debit)::bigint AS bal FROM gl_lines l
     WHERE l.account_code LIKE '331%' AND l.partner_type = 'SUPPLIER' AND l.partner_id = ${supplierId}`;
  return r?.bal ?? 0n;
}

export interface SupplierPosition {
  /** số còn phải trả trên sổ cái (TK 331 theo nhà cung cấp, toàn công ty); âm là đang trả trước */
  balance: bigint;
  /** tổng các hoá đơn còn hiệu lực chưa ghi đã trả */
  unpaidTotal: bigint;
  /** tiền giữ lại bảo hành còn giữ của các hoá đơn đã ghi trả: vẫn nằm trong số dư sổ cái nhưng chưa đến hạn trả */
  retentionOnPaid: bigint;
  /**
   * Tiền đã trả (hoặc đã giảm trừ) mà chưa gắn hoá đơn nào: tổng hoá đơn chưa trả cộng tiền giữ lại, trừ số còn phải trả trên sổ cái.
   * Dương: có khoản trả trước, khoản trả ghi theo cách cũ không chọn hoá đơn, hoặc khoản cấn trừ (bồi thường, cọc bao bì). Âm: sổ cái
   * còn công nợ không có hoá đơn trong phần mềm (số dư đầu kỳ nhập bằng chứng từ tay, mua tài sản ghi nợ, hàng đang đi đường, cọc
   * bao bì, tiền giữ lại đã nhả chưa trả). Hai phần này bù trừ nhau trong một con số: xem "Giới hạn" ở docs/AP_PAYMENTS.md.
   */
  unlinked: bigint;
}

/**
 * Vị thế công nợ của một nhà cung cấp, so hoá đơn với sổ cái. Sổ cái là gốc; dấu "đã trả" trên hoá đơn chỉ là lớp theo dõi, nên
 * chênh lệch giữa hai bên cho biết có tiền đã trả chưa gắn hoá đơn hay không. Toàn công ty, không lọc cơ sở.
 */
export async function supplierPositionTx(tx: Tx, supplierId: string): Promise<SupplierPosition> {
  const [balance, unpaid, ret] = await Promise.all([
    supplierLedgerBalanceTx(tx, supplierId),
    // hoá đơn có chứng từ ghi sổ đã bị đảo thì sổ cái không còn công nợ của nó: không tính
    tx.$queryRaw<{ s: bigint | null }[]>`
      SELECT SUM(i.total)::bigint AS s FROM purchase_invoices i
       WHERE i.supplier_id = ${supplierId}::uuid AND i.status = 'POSTED' AND i.paid_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM gl_entries x WHERE x.reversal_of_id = i.gl_entry_id)`,
    tx.$queryRaw<{ s: bigint | null }[]>`
      SELECT SUM(m.retention_amount)::bigint AS s FROM capex_milestones m JOIN purchase_invoices i ON i.id = m.purchase_invoice_id
       WHERE m.status = 'CERTIFIED' AND m.retention_released_at IS NULL AND m.retention_amount > 0
         AND i.status = 'POSTED' AND i.paid_at IS NOT NULL AND i.supplier_id = ${supplierId}::uuid`,
  ]);
  const unpaidTotal = unpaid[0]?.s ?? 0n;
  const retentionOnPaid = ret[0]?.s ?? 0n;
  return { balance, unpaidTotal, retentionOnPaid, unlinked: unpaidTotal + retentionOnPaid - balance };
}

export interface UnpaidInvoice {
  id: string;
  serial: string;
  invoiceNo: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  propertyId: string;
  description: string;
  total: bigint;
  /** tiền giữ lại bảo hành chưa đến lúc trả */
  retention: bigint;
  /** số tiền trả được lúc này: tổng hoá đơn trừ phần giữ lại */
  payable: bigint;
  /** từ ngưỡng 5 triệu: chuyển khoản phải có số chứng từ, trả tiền mặt thì mất khấu trừ thuế */
  needsNonCash: boolean;
  vat: bigint;
  /** lý do chưa trả được (lệch đối chiếu chưa duyệt, mốc công trình chưa nghiệm thu); null là trả được */
  blocked: string | null;
}

/** Số hoá đơn chưa trả tối đa đưa lên khung Trả nhà cung cấp trong một lần (đến hạn sớm nhất trước) */
export const UNPAID_LIST_MAX = 500;

/** Số hoá đơn còn hiệu lực chưa đánh dấu đã trả của một nhà cung cấp (theo cơ sở nếu có lọc), để nói rõ khi danh sách bị cắt. */
export const unpaidInvoiceCountTx = (tx: Tx, supplierId: string, propertyId?: string) => tx.purchaseInvoice.count({ where: { supplierId, propertyId, status: PurchaseInvoiceStatus.POSTED, paidAt: null } });

/** Hoá đơn mua vào còn hiệu lực, chưa đánh dấu đã trả của một nhà cung cấp, đến hạn sớm nhất trước. */
export async function unpaidInvoicesTx(tx: Tx, supplierId: string, propertyId?: string): Promise<UnpaidInvoice[]> {
  const list = await tx.purchaseInvoice.findMany({
    where: { supplierId, propertyId, status: PurchaseInvoiceStatus.POSTED, paidAt: null },
    select: { id: true, serial: true, invoiceNo: true, invoiceDate: true, dueDate: true, propertyId: true, description: true, total: true, vat: true, status: true, matchStatus: true, glEntryId: true },
    orderBy: [{ dueDate: 'asc' }, { invoiceDate: 'asc' }, { createdAt: 'asc' }],
    take: UNPAID_LIST_MAX,
  });
  const ids = list.map((i) => i.id);
  const [held, reversed, pending] = await Promise.all([
    retentionHeldTx(tx, ids),
    reversedInvoiceVouchersTx(tx, list),
    ids.length ? tx.capexMilestone.findMany({ where: { purchaseInvoiceId: { in: ids }, status: CapexMilestoneStatus.PENDING }, select: { purchaseInvoiceId: true, name: true } }) : Promise.resolve([]),
  ]);
  const waiting = new Map(pending.map((m) => [m.purchaseInvoiceId!, m.name]));
  const threshold = noncashThreshold();
  return list.map((i) => {
    const retention = held.get(i.id) ?? 0n;
    const blocked = reversed.has(i.id)
      ? `Chứng từ ghi sổ của hoá đơn đã bị đảo (${reversed.get(i.id)}): sổ cái không còn công nợ của hoá đơn này`
      : i.matchStatus === PurchaseMatchStatus.VARIANCE
        ? 'Lệch đối chiếu đơn mua, nhập kho: chờ quản lý duyệt chênh lệch'
        : waiting.has(i.id)
          ? `Mốc công trình "${waiting.get(i.id)}" chưa nghiệm thu`
          : !readyForPayment(i)
            ? 'Chưa trả được'
            : null;
    return { id: i.id, serial: i.serial, invoiceNo: i.invoiceNo, invoiceDate: fromDbDate(i.invoiceDate), dueDate: fromDbDate(i.dueDate), propertyId: i.propertyId, description: i.description, total: i.total, vat: i.vat, retention, payable: i.total - retention, needsNonCash: i.total >= threshold, blocked };
  });
}

export interface OpenPayment {
  entryId: string;
  voucherNo: string;
  date: IsoDate;
  propertyId: string | null;
  method: 'CASH' | 'BANK';
  description: string;
  amount: bigint;
  /** số tiền của chứng từ trừ tổng các hoá đơn đang ghi trả bằng nó */
  remainder: bigint;
}

/**
 * Chứng từ trả tiền của một nhà cung cấp (phiếu chi / báo nợ lập ở khung Trả nhà cung cấp hoặc lập tay ở Sổ nhật ký, Nợ 331 đúng nhà
 * cung cấp, chưa đảo) mà tổng các hoá đơn đang ghi trả bằng nó còn nhỏ hơn số tiền của chứng từ: khoản trả trước, hoặc khoản trả ghi
 * theo cách cũ không chỉ rõ hoá đơn. Chứng từ của phân hệ khác (kho, hàng ra đảo, tài sản) không đứng tên: huỷ ở phân hệ đó.
 * Đây là danh sách chứng từ có thể đứng tên cho việc ghi nhận một hoá đơn đã trả; trả được bao nhiêu thì theo sổ cái
 * (supplierPositionTx), vì chứng từ trả tiền giữ lại bảo hành hay trả công nợ đầu kỳ cũng nằm trong danh sách này mãi.
 * Hoá đơn đã huỷ không tính: tiền đã trả cho hoá đơn bị huỷ trở lại là tiền chưa gắn hoá đơn, gắn được vào hoá đơn thay thế.
 */
export async function openPaymentsTx(tx: Tx, supplierId: string, entryId?: string): Promise<OpenPayment[]> {
  const one = entryId ? Prisma.sql`AND e.id = ${entryId}::uuid` : Prisma.empty;
  const rows = await tx.$queryRaw<{ id: string; voucher_no: string; voucher_type: string; posting_date: Date; property_id: string | null; description: string; amount: bigint; used: bigint }[]>`
    SELECT e.id, e.voucher_no, e.voucher_type, e.posting_date, e.property_id, e.description, p.amount,
           COALESCE((SELECT SUM(i.total) FROM purchase_invoices i WHERE i.paid_entry_id = e.id AND i.status = 'POSTED'), 0)::bigint AS used
      FROM gl_entries e
      JOIN LATERAL (
        SELECT SUM(l.debit - l.credit)::bigint AS amount
          FROM gl_lines l
         WHERE l.entry_id = e.id AND l.account_code LIKE '331%' AND l.partner_type = 'SUPPLIER' AND l.partner_id = ${supplierId}
      ) p ON p.amount > 0
     WHERE e.source IN (${SRC_SETTLEMENT}, ${SRC_MANUAL}) AND e.voucher_type IN ('PC', 'BN') AND e.reversal_of_id IS NULL ${one}
       AND NOT EXISTS (SELECT 1 FROM gl_entries x WHERE x.reversal_of_id = e.id)
     ORDER BY e.posting_date, e.voucher_no`;
  return rows
    .map((x) => ({ entryId: x.id, voucherNo: x.voucher_no, date: fromDbDate(x.posting_date), propertyId: x.property_id, method: x.voucher_type === 'PC' ? ('CASH' as const) : ('BANK' as const), description: x.description, amount: x.amount, remainder: x.amount > x.used ? x.amount - x.used : 0n }))
    .filter((x) => x.remainder > 0n);
}

/** Số tham chiếu của bút toán loại thuế khỏi khấu trừ: lần đầu là NCVAT:<hoá đơn>; trả lại sau khi phiếu chi bị đảo thì thêm số thứ tự. */
export async function nextNonCashVatRefTx(tx: Tx, invoiceId: string): Promise<string> {
  const n = await tx.glEntry.count({ where: { source: SRC_NONCASH_VAT, sourceRef: { startsWith: `NCVAT:${invoiceId}` } } });
  return n === 0 ? `NCVAT:${invoiceId}` : `NCVAT:${invoiceId}:${n + 1}`;
}

/**
 * Đảo bút toán loại thuế khỏi khấu trừ còn hiệu lực của một hoá đơn (Nợ TK chi phí, Có 1331), nếu có. Dòng đảo không ghi trước ngày
 * của chính bút toán được đảo. Trả về số chứng từ đảo, hoặc null khi hoá đơn không có bút toán nào còn hiệu lực.
 */
export async function reverseNonCashVatTx(tx: Tx, ledger: LedgerService, invoiceId: string, postingDate: IsoDate, reason: string, actor: string): Promise<string | null> {
  const adj = await tx.glEntry.findFirst({ where: { source: SRC_NONCASH_VAT, sourceRef: { startsWith: `NCVAT:${invoiceId}` }, reversedBy: { is: null } }, orderBy: { createdAt: 'desc' }, select: { id: true, postingDate: true } });
  if (!adj) return null;
  const on = fromDbDate(adj.postingDate);
  return (await ledger.reverseTx(tx, adj.id, postingDate > on ? postingDate : on, reason, actor)).voucherNo;
}

/**
 * Khoá chứng từ chi và các hoá đơn đang ghi trả bằng nó trước khi đảo. Mọi đường (trả, ghi nhận đã trả, huỷ hoá đơn, đảo phiếu chi)
 * khoá theo cùng một thứ tự: chứng từ chi, rồi hoá đơn, rồi mới tới số chứng từ mới, để hai thao tác cùng lúc trên một hoá đơn chờ
 * nhau chứ không khoá chéo nhau.
 */
export async function lockPaymentTx(tx: Tx, entryId: string): Promise<void> {
  if (!UUID.test(entryId)) return;
  await tx.$queryRaw`SELECT id FROM gl_entries WHERE id = ${entryId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM purchase_invoices WHERE paid_entry_id = ${entryId}::uuid ORDER BY id FOR UPDATE`;
}

/**
 * Chứng từ chi vừa bị đảo: các hoá đơn mua vào đang ghi "đã trả" bằng chứng từ đó trở lại chưa trả. Hoá đơn từ ngưỡng đã bị loại
 * khỏi khấu trừ vì trả tiền mặt thì bút toán loại thuế (Nợ TK chi phí, Có 1331) cũng được đảo, trạng thái thuế về "Chờ thanh toán".
 * Gọi trong cùng giao dịch với bút toán đảo. Trả về số các hoá đơn còn hiệu lực đã mở lại. Hoá đơn đã huỷ sau khi trả cũng được gỡ dấu
 * đã trả (và đảo bút toán loại thuế nếu có) nhưng không "trở lại chưa trả", nên không nằm trong danh sách trả về.
 */
export async function unmarkPaidByEntryTx(tx: Tx, ledger: LedgerService, audit: AuditService, entry: { id: string; voucherNo: string }, postingDate: IsoDate, actor: string): Promise<string[]> {
  if (!UUID.test(entry.id)) return [];
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM purchase_invoices WHERE paid_entry_id = ${entry.id}::uuid ORDER BY id FOR UPDATE`;
  if (!locked.length) return [];
  const list = await tx.purchaseInvoice.findMany({ where: { id: { in: locked.map((x) => x.id) } }, select: { id: true, serial: true, invoiceNo: true, total: true, propertyId: true, status: true, taxDeductibility: true, paidAt: true, paidMethod: true, nonCashPaymentRef: true } });
  const threshold = noncashThreshold();
  for (const i of list) {
    const what = i.status === PurchaseInvoiceStatus.POSTED ? 'trở lại chưa trả' : 'đã huỷ từ trước';
    const vatReversal = i.taxDeductibility === 'NON_DEDUCTIBLE_TAX_ADJUSTMENT' ? await reverseNonCashVatTx(tx, ledger, i.id, postingDate, `phiếu chi ${entry.voucherNo} đã đảo, hoá đơn ${i.serial}/${i.invoiceNo} ${what}`, actor) : null;
    await tx.purchaseInvoice.update({ where: { id: i.id }, data: { paidMethod: null, paidAt: null, paidEntryId: null, nonCashPaymentRef: null, taxDeductibility: deductibilityOnCreate(i.total, threshold) } });
    await audit.log(tx, {
      actor, propertyId: i.propertyId, action: 'purchase_invoice.unpaid', entity: 'purchase_invoice', entityId: i.id, sensitive: true,
      before: { paidAt: i.paidAt ? fromDbDate(i.paidAt) : null, paidMethod: i.paidMethod, nonCashPaymentRef: i.nonCashPaymentRef, taxDeductibility: i.taxDeductibility },
      after: { reversedPayment: entry.voucherNo, vatAdjustmentReversal: vatReversal },
    });
  }
  return list.filter((i) => i.status === PurchaseInvoiceStatus.POSTED).map((i) => `${i.serial}/${i.invoiceNo}`);
}
